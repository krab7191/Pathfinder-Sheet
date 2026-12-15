//! charsheet server: private character-sheet app (placeholder name, see docs/DECISIONS.md D7).

pub mod auth;
pub mod cli;
pub mod config;
pub mod error;
pub mod html;
pub mod routes;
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
}

impl AppState {
    pub fn new(store: Store, config: Config) -> Self {
        Self {
            store,
            config: Arc::new(config),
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
