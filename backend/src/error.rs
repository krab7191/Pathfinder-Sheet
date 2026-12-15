use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};

/// Errors a handler can return. Internal details are logged, never sent to the client.
#[derive(Debug)]
pub enum AppError {
    Database(sqlx::Error),
    /// Also used for "exists but isn't yours": the two must look identical.
    NotFound,
    /// The request is well-formed but not allowed in the current state.
    Conflict(&'static str),
    /// The request itself is wrong (bad input); the message is shown to the user.
    Invalid(&'static str),
}

impl From<sqlx::Error> for AppError {
    fn from(e: sqlx::Error) -> Self {
        Self::Database(e)
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, message) = match self {
            Self::Database(e) => {
                tracing::error!(error = %e, "database error");
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "The database is unavailable. Your changes were not saved; please retry.",
                )
            }
            Self::NotFound => (StatusCode::NOT_FOUND, "Not found."),
            Self::Conflict(m) => (StatusCode::CONFLICT, m),
            Self::Invalid(m) => (StatusCode::UNPROCESSABLE_ENTITY, m),
        };
        (status, Json(serde_json::json!({ "error": message }))).into_response()
    }
}
