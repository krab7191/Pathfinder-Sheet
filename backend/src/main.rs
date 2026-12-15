//! Local launcher. Kept small on purpose: it's the only file excluded from
//! coverage (docs/DECISIONS.md D12). All behaviour lives in the library.

use charsheet_server::{Config, Store, cli, prepare};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    load_env_files();
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    tracing_subscriber::fmt().with_env_filter(filter).init();

    if std::env::args().nth(1).as_deref() == Some("hash-password") {
        println!("{}", cli::hash_password_cmd(std::io::stdin().lock())?);
        return Ok(());
    }

    let config = Config::from_lookup(|k| std::env::var(k).ok())?;
    let store = Store::connect(&config.database_url).await.map_err(|e| {
        format!("could not connect to the database ({e}). Is it running? Try `make db-up`, or `make doctor`.")
    })?;
    let app = prepare(store, config).await?;
    let addr = std::env::var("BIND").unwrap_or_else(|_| "127.0.0.1:8000".into());
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .map_err(|e| format!("could not listen on {addr} ({e}). Is another server already running? See `make doctor`."))?;
    tracing::info!("listening on http://{addr}");
    // Peer addresses feed login rate limiting (see ratelimit.rs).
    let app = app.into_make_service_with_connect_info::<std::net::SocketAddr>();
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    tracing::info!("shut down cleanly");
    Ok(())
}

/// Local development convenience: real environment > `.env.local` > `.env`.
/// Neither file overrides a variable that's already set. The production entry
/// point never reads these files. Set CHARSHEET_NO_DOTENV=1 to skip (e2e does).
fn load_env_files() {
    if std::env::var_os("CHARSHEET_NO_DOTENV").is_some() {
        return;
    }
    let _ = dotenvy::from_filename(".env.local");
    let _ = dotenvy::dotenv();
}

/// Ctrl-C everywhere, plus SIGTERM on Unix (what Docker, Kubernetes and most
/// hosts send) so in-flight requests finish before the process exits.
async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
}
