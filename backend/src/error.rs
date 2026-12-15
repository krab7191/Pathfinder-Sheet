use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};

/// Errors a handler can return. Internal details are logged, never sent to the client.
#[derive(Debug)]
pub enum AppError {
    Database(sqlx::Error),
}

impl From<sqlx::Error> for AppError {
    fn from(e: sqlx::Error) -> Self {
        Self::Database(e)
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let Self::Database(e) = self;
        tracing::error!(error = %e, "database error");
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({ "error": "The database is unavailable. Your changes were not saved; please retry." })),
        )
            .into_response()
    }
}
