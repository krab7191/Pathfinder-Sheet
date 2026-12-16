//! All database access goes through [`Store`]. Swapping databases means rewriting this file only.

use serde_json::Value;
use sqlx::postgres::PgPoolOptions;
use sqlx::types::{Json, Uuid};
use sqlx::{PgPool, Postgres, Transaction};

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

    /// Delete an account and everything it owns (sessions and characters, via
    /// ON DELETE CASCADE). False if no such user.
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

    // ---- Characters (D26) ----------------------------------------------------
    //
    // Two walls (SEC-12, SEC-16): every query below filters on `owner_id`, AND
    // runs inside `owned_by`, which switches to a role that row-level security
    // restricts to that owner's rows. Either wall alone keeps users apart.

    /// A transaction that can only see and touch `owner`'s characters.
    async fn owned_by(&self, owner: i64) -> Result<Transaction<'static, Postgres>, sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("SELECT set_config('charsheet.user_id', $1, true)")
            .bind(owner.to_string())
            .execute(&mut *tx)
            .await?;
        sqlx::query("SET LOCAL ROLE charsheet_owner_scoped")
            .execute(&mut *tx)
            .await?;
        Ok(tx)
    }

    /// The owner's characters, most recently changed first.
    pub async fn list_characters(&self, owner: i64) -> Result<Vec<CharacterSummary>, sqlx::Error> {
        let mut tx = self.owned_by(owner).await?;
        let rows = sqlx::query_as(&format!(
            "SELECT {SUMMARY_COLUMNS} FROM characters WHERE owner_id = $1
             ORDER BY characters.updated_at DESC, characters.id"
        ))
        .bind(owner)
        .fetch_all(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(rows)
    }

    /// Create a character. `None` if the owner already has `MAX_CHARACTERS`.
    pub async fn create_character(
        &self,
        owner: i64,
        data: &Value,
    ) -> Result<Option<Character>, sqlx::Error> {
        let mut tx = self.owned_by(owner).await?;
        let (count,): (i64,) =
            sqlx::query_as("SELECT count(*) FROM characters WHERE owner_id = $1")
                .bind(owner)
                .fetch_one(&mut *tx)
                .await?;
        if count >= MAX_CHARACTERS {
            return Ok(None);
        }
        let created = sqlx::query_as(&format!(
            "INSERT INTO characters (owner_id, data) VALUES ($1, $2)
             RETURNING {CHARACTER_COLUMNS}"
        ))
        .bind(owner)
        .bind(Json(data))
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Some(created))
    }

    pub async fn character(&self, owner: i64, id: Uuid) -> Result<Option<Character>, sqlx::Error> {
        let mut tx = self.owned_by(owner).await?;
        let row = sqlx::query_as(&format!(
            "SELECT {CHARACTER_COLUMNS} FROM characters WHERE id = $1 AND owner_id = $2"
        ))
        .bind(id)
        .bind(owner)
        .fetch_optional(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    /// Save a new version of the sheet, if `revision` is still the latest.
    pub async fn save_character(
        &self,
        owner: i64,
        id: Uuid,
        revision: i32,
        data: &Value,
    ) -> Result<Saved, sqlx::Error> {
        let mut tx = self.owned_by(owner).await?;
        let saved: Option<Character> = sqlx::query_as(&format!(
            "UPDATE characters
             SET data = $4, revision = revision + 1, updated_at = now()
             WHERE id = $1 AND owner_id = $2 AND revision = $3
             RETURNING {CHARACTER_COLUMNS}"
        ))
        .bind(id)
        .bind(owner)
        .bind(revision)
        .bind(Json(data))
        .fetch_optional(&mut *tx)
        .await?;
        let outcome = match saved {
            Some(c) => Saved::Ok(c),
            None => {
                let current: Option<(i32,)> = sqlx::query_as(
                    "SELECT revision FROM characters WHERE id = $1 AND owner_id = $2",
                )
                .bind(id)
                .bind(owner)
                .fetch_optional(&mut *tx)
                .await?;
                current.map_or(Saved::Missing, |(r,)| Saved::Stale(r))
            }
        };
        tx.commit().await?;
        Ok(outcome)
    }

    /// False if there was no such character (or it isn't the owner's).
    pub async fn delete_character(&self, owner: i64, id: Uuid) -> Result<bool, sqlx::Error> {
        let mut tx = self.owned_by(owner).await?;
        let deleted = sqlx::query("DELETE FROM characters WHERE id = $1 AND owner_id = $2")
            .bind(id)
            .bind(owner)
            .execute(&mut *tx)
            .await?
            .rows_affected();
        tx.commit().await?;
        Ok(deleted == 1)
    }
}

/// Per-account cap, so one account can't fill the (free, 0.5 GB) database.
pub const MAX_CHARACTERS: i64 = 200;

const SUMMARY_COLUMNS: &str = "id, name,
     left(coalesce(data ->> 'race', ''), 60) AS race,
     left(coalesce(data ->> 'level', ''), 60) AS level,
     revision,
     to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS updated_at";

const CHARACTER_COLUMNS: &str = "id, name, data, revision,
     to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at,
     to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS updated_at";

/// A character in the owner's list. No sheet data beyond what the list shows.
#[derive(Clone, Debug, PartialEq, sqlx::FromRow, serde::Serialize)]
pub struct CharacterSummary {
    pub id: Uuid,
    pub name: String,
    pub race: String,
    pub level: String,
    pub revision: i32,
    /// UTC, RFC 3339.
    pub updated_at: String,
}

/// A whole character: the sheet document plus its metadata.
#[derive(Clone, Debug, PartialEq, sqlx::FromRow, serde::Serialize)]
pub struct Character {
    pub id: Uuid,
    pub name: String,
    pub data: Json<Value>,
    pub revision: i32,
    pub created_at: String,
    pub updated_at: String,
}

/// Outcome of saving a character.
#[derive(Debug, PartialEq)]
pub enum Saved {
    Ok(Character),
    /// Someone saved since: this is the latest revision.
    Stale(i32),
    Missing,
}
