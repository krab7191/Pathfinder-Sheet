//! All database access goes through [`Store`]. Swapping databases means rewriting this file only.

use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;

use crate::auth::{self, SESSION_DAYS};
use crate::config::BootstrapUser;

#[derive(Clone, Debug, PartialEq, Eq, sqlx::FromRow)]
pub struct User {
    pub id: i64,
    pub username: String,
}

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
            "INSERT INTO users (username, password_hash)
             SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM users)",
        )
        .bind(auth::normalize_username(&user.username))
        .bind(&user.password_hash)
        .execute(&self.pool)
        .await?
        .rows_affected();
        Ok(created == 1)
    }

    pub async fn create_user(
        &self,
        username: &str,
        password_hash: &str,
    ) -> Result<User, sqlx::Error> {
        sqlx::query_as(
            "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
        )
        .bind(auth::normalize_username(username))
        .bind(password_hash)
        .fetch_one(&self.pool)
        .await
    }

    /// The user and their password hash, by (normalized) username.
    pub async fn user_credentials(
        &self,
        username: &str,
    ) -> Result<Option<(User, String)>, sqlx::Error> {
        let row: Option<(i64, String, String)> =
            sqlx::query_as("SELECT id, username, password_hash FROM users WHERE username = $1")
                .bind(auth::normalize_username(username))
                .fetch_optional(&self.pool)
                .await?;
        Ok(row.map(|(id, username, hash)| (User { id, username }, hash)))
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
             SELECT u.id, u.username FROM users u JOIN s ON s.user_id = u.id",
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
