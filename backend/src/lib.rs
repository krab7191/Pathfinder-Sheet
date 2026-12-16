//! charsheet server: private character-sheet app (placeholder name, see docs/DECISIONS.md D7).

pub mod admin;
pub mod auth;
pub mod characters;
pub mod cli;
pub mod config;
pub mod error;
pub mod html;
pub mod ratelimit;
pub mod routes;
pub mod security;
pub mod store;

use std::sync::Arc;

pub use config::Config;
pub use routes::build_router;
pub use store::Store;

/// Shared state handed to every request handler.
#[derive(Clone)]
pub struct AppState {
    pub store: Store,
    pub config: Arc<Config>,
    pub login_limiter: Arc<ratelimit::LoginLimiter>,
    pub security_headers: Arc<security::SecurityHeaders>,
}

impl AppState {
    pub fn new(store: Store, config: Config) -> Self {
        Self::with_login_policy(store, config, ratelimit::Policy::default())
    }

    pub fn with_login_policy(store: Store, config: Config, policy: ratelimit::Policy) -> Self {
        // Secure cookies mean we're served over https, so HSTS is safe to send.
        let https = config.cookie_secure;
        let security_headers = security::SecurityHeaders::for_static_dir(&config.static_dir, https);
        Self {
            store,
            config: Arc::new(config),
            login_limiter: Arc::new(ratelimit::LoginLimiter::new(policy)),
            security_headers: Arc::new(security_headers),
        }
    }
}

/// Run migrations, create the bootstrap user if configured, and build the app.
/// Used by the launcher in `main.rs`; any future host entry point should call it too.
pub async fn prepare(
    store: Store,
    config: Config,
) -> Result<axum::Router, sqlx::migrate::MigrateError> {
    store.migrate().await?;
    if let Some(user) = &config.bootstrap
        && store.bootstrap(user).await?
    {
        tracing::info!(username = %user.username, "created bootstrap user");
    }
    Ok(build_router(AppState::new(store, config)))
}
