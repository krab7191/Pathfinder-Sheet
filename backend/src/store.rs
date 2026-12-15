//! All database access goes through [`Store`]. Swapping databases means rewriting this file only.

use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;

use crate::auth::{self, SESSION_DAYS};
use crate::config::BootstrapUser;

/// What an account may do. Admins manage accounts; nobody, admins included,
/// can see another user's characters (docs/DECISIONS.md D24).
#[derive(Clone, Copy, Debug, PartialEq, Eq, sqlx::Type, serde::Serialize, serde::Deserialize)]
#[sqlx(type_name = "user_role", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
pub enum Role {
    User,
    Admin,
}

/// The signed-in user, attached to every authenticated request.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::FromRow)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub role: Role,
}

/// An account as the admin page shows it. No password hashes, no sheet data.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::FromRow, serde::Serialize)]
pub struct Account {
    pub id: i64,
    pub username: String,
    pub role: Role,
    pub disabled: bool,
    /// UTC, RFC 3339.
    pub created_at: String,
    /// Devices currently signed in.
    pub sessions: i64,
}

/// Outcome of creating an account.
#[derive(Debug, PartialEq, Eq)]
pub enum Created {
    Ok(Account),
    UsernameTaken,
}

const ACCOUNT_COLUMNS: &str = "u.id, u.username, u.role, u.disabled_at IS NOT NULL AS disabled,
     to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at,
     (SELECT count(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now()) AS sessions";

#[derive(Clone)]
pub struct Store {
    pool: PgPool,
}

impl Store {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Connect with a short server-selection timeout so a dead database fails fast
    /// instead of hanging requests (the old app's 503s).
    pub async fn connect(url: &str) -> Result<Self, sqlx::Error> {
        let pool = PgPoolOptions::new()
            .max_connections(5)
            .acquire_timeout(std::time::Duration::from_secs(5))
            .connect(url)
            .await?;
        Ok(Self::new(pool))
    }

    pub async fn migrate(&self) -> Result<(), sqlx::migrate::MigrateError> {
        sqlx::migrate!("./migrations").run(&self.pool).await
    }

    pub async fn ping(&self) -> Result<(), sqlx::Error> {
        sqlx::query("SELECT 1")
            .execute(&self.pool)
            .await
            .map(|_| ())
    }

    /// Create the bootstrap user, but only while there are no users at all.
    /// Returns true if a user was created.
    pub async fn bootstrap(&self, user: &BootstrapUser) -> Result<bool, sqlx::Error> {
        let created = sqlx::query(
            "INSERT INTO users (username, password_hash, role)
             SELECT $1, $2, 'admin' WHERE NOT EXISTS (SELECT 1 FROM users)",
        )
        .bind(auth::normalize_username(&user.username))
        .bind(&user.password_hash)
        .execute(&self.pool)
        .await?
        .rows_affected();
        Ok(created == 1)
    }

    /// Create an ordinary user (tests and tooling; the admin page uses `create_account`).
    pub async fn create_user(
        &self,
        username: &str,
        password_hash: &str,
    ) -> Result<User, sqlx::Error> {
        sqlx::query_as(
            "INSERT INTO users (username, password_hash) VALUES ($1, $2)
             RETURNING id, username, role",
        )
        .bind(auth::normalize_username(username))
        .bind(password_hash)
        .fetch_one(&self.pool)
        .await
    }

    /// Create an account. `username` must already be normalized and valid.
    pub async fn create_account(
        &self,
        username: &str,
        password_hash: &str,
        role: Role,
    ) -> Result<Created, sqlx::Error> {
        let inserted: Option<(i64,)> = sqlx::query_as(
            "INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3)
             ON CONFLICT (username) DO NOTHING RETURNING id",
        )
        .bind(username)
        .bind(password_hash)
        .bind(role)
        .fetch_optional(&self.pool)
        .await?;
        match inserted {
            Some((id,)) => Ok(Created::Ok(
                self.account(id).await?.expect("row was just inserted"),
            )),
            None => Ok(Created::UsernameTaken),
        }
    }

    pub async fn account(&self, id: i64) -> Result<Option<Account>, sqlx::Error> {
        sqlx::query_as(&format!(
            "SELECT {ACCOUNT_COLUMNS} FROM users u WHERE u.id = $1"
        ))
        .bind(id)
        .fetch_optional(&self.pool)
        .await
    }

    pub async fn list_accounts(&self) -> Result<Vec<Account>, sqlx::Error> {
        sqlx::query_as(&format!(
            "SELECT {ACCOUNT_COLUMNS} FROM users u ORDER BY u.username"
        ))
        .fetch_all(&self.pool)
        .await
    }

    /// Replace a password and sign the user out everywhere. False if no such user.
    pub async fn set_password(&self, id: i64, password_hash: &str) -> Result<bool, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        let changed = sqlx::query("UPDATE users SET password_hash = $2 WHERE id = $1")
            .bind(id)
            .bind(password_hash)
            .execute(&mut *tx)
            .await?
            .rows_affected();
        sqlx::query("DELETE FROM sessions WHERE user_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(changed == 1)
    }

    /// Disable (sessions end at once; data kept) or re-enable. False if no such user.
    pub async fn set_enabled(&self, id: i64, enabled: bool) -> Result<bool, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        let changed = sqlx::query(
            "UPDATE users SET disabled_at = CASE WHEN $2 THEN NULL ELSE coalesce(disabled_at, now()) END
             WHERE id = $1",
        )
        .bind(id)
        .bind(enabled)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if !enabled {
            sqlx::query("DELETE FROM sessions WHERE user_id = $1")
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(changed == 1)
    }

    pub async fn set_role(&self, id: i64, role: Role) -> Result<bool, sqlx::Error> {
        let changed = sqlx::query("UPDATE users SET role = $2 WHERE id = $1")
            .bind(id)
            .bind(role)
            .execute(&self.pool)
            .await?
            .rows_affected();
        Ok(changed == 1)
    }

    /// Delete an account and everything it owns (sessions now, characters later,
    /// via ON DELETE CASCADE). False if no such user.
    pub async fn delete_user(&self, id: i64) -> Result<bool, sqlx::Error> {
        let changed = sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await?
            .rows_affected();
        Ok(changed == 1)
    }

    /// The user and their password hash, by (normalized) username.
    pub async fn user_credentials(
        &self,
        username: &str,
    ) -> Result<Option<(User, String)>, sqlx::Error> {
        // Disabled accounts look exactly like unknown ones.
        let row: Option<(i64, String, Role, String)> = sqlx::query_as(
            "SELECT id, username, role, password_hash FROM users
             WHERE username = $1 AND disabled_at IS NULL",
        )
        .bind(auth::normalize_username(username))
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|(id, username, role, hash)| (User { id, username, role }, hash)))
    }

    /// Start a session. Also clears out expired sessions.
    pub async fn create_session(&self, user_id: i64, token: &str) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM sessions WHERE expires_at <= now()")
            .execute(&self.pool)
            .await?;
        sqlx::query(
            "INSERT INTO sessions (token_hash, user_id, expires_at)
             VALUES ($1, $2, now() + make_interval(days => $3))",
        )
        .bind(auth::token_hash(token))
        .bind(user_id)
        .bind(SESSION_DAYS as i32)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Look up a live session and push its expiry out (sliding expiry).
    pub async fn touch_session(&self, token: &str) -> Result<Option<User>, sqlx::Error> {
        sqlx::query_as(
            "WITH s AS (
                 UPDATE sessions SET expires_at = now() + make_interval(days => $2)
                 WHERE token_hash = $1 AND expires_at > now()
                 RETURNING user_id
             )
             SELECT u.id, u.username, u.role FROM users u JOIN s ON s.user_id = u.id
             WHERE u.disabled_at IS NULL",
        )
        .bind(auth::token_hash(token))
        .bind(SESSION_DAYS as i32)
        .fetch_optional(&self.pool)
        .await
    }

    pub async fn delete_session(&self, token: &str) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
            .bind(auth::token_hash(token))
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}
