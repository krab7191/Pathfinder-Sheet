//! Account management for admins (docs/DECISIONS.md D24, RTM AUTH-14..18, SEC-13).
//!
//! Everything here sits behind `require_admin`. Non-admins get the same 404 as
//! any unknown API path, so they can't even tell these routes exist. Admins
//! manage *accounts* only: nothing here reads or returns anyone's characters.

use axum::extract::{Path, Request, State};
use axum::http::StatusCode;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use serde::Deserialize;

use crate::AppState;
use crate::auth;
use crate::error::AppError;
use crate::store::{Account, Created, Role, User};

/// Routes, already guarded. Merge into the session-protected router.
pub fn routes(state: AppState) -> Router<AppState> {
    Router::new()
        .route("/api/v1/admin/users", get(list).post(create))
        .route("/api/v1/admin/users/{id}", axum::routing::delete(remove))
        .route("/api/v1/admin/users/{id}/password", post(reset_password))
        .route("/api/v1/admin/users/{id}/access", put(set_access))
        .route("/api/v1/admin/users/{id}/role", put(set_role))
        .route_layer(axum::middleware::from_fn_with_state(state, require_admin))
}

async fn require_admin(
    Extension(user): Extension<User>,
    req: Request,
    next: Next,
) -> Result<Response, AppError> {
    if user.role != Role::Admin {
        return Err(AppError::NotFound);
    }
    Ok(next.run(req).await)
}

/// An admin can't lock themselves out, so there is always at least one admin.
fn not_yourself(me: &User, id: i64) -> Result<(), AppError> {
    if me.id == id {
        return Err(AppError::Conflict(
            "You can't do that to your own account. Ask another admin.",
        ));
    }
    Ok(())
}

fn found(changed: bool) -> Result<(), AppError> {
    changed.then_some(()).ok_or(AppError::NotFound)
}

async fn hash(password: String) -> String {
    // argon2 is deliberately slow; keep it off the async worker threads.
    tokio::task::spawn_blocking(move || auth::hash_password(&password))
        .await
        .expect("password hashing panicked")
}

async fn list(State(st): State<AppState>) -> Result<Json<Vec<Account>>, AppError> {
    Ok(Json(st.store.list_accounts().await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewUser {
    username: String,
    #[serde(default = "default_role")]
    role: Role,
}

fn default_role() -> Role {
    Role::User
}

/// The generated password is in this response and nowhere else: it's never
/// stored or logged, so the admin must pass it on now.
async fn create(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Json(new): Json<NewUser>,
) -> Result<Response, AppError> {
    let username = auth::normalize_username(&new.username);
    auth::validate_username(&username).map_err(AppError::Invalid)?;
    let password = auth::generate_password();
    let password_hash = hash(password.clone()).await;
    match st
        .store
        .create_account(&username, &password_hash, new.role)
        .await?
    {
        Created::Ok(account) => {
            tracing::info!(admin = %me.username, user = %username, role = ?new.role, "account created");
            let body = serde_json::json!({ "account": account, "password": password });
            Ok((StatusCode::CREATED, Json(body)).into_response())
        }
        Created::UsernameTaken => Err(AppError::Conflict("That username is already taken.")),
    }
}

async fn reset_password(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Path(id): Path<i64>,
) -> Result<Json<serde_json::Value>, AppError> {
    not_yourself(&me, id)?;
    let password = auth::generate_password();
    let password_hash = hash(password.clone()).await;
    found(st.store.set_password(id, &password_hash).await?)?;
    tracing::info!(admin = %me.username, user_id = id, "password reset; sessions ended");
    Ok(Json(serde_json::json!({ "password": password })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Access {
    enabled: bool,
}

async fn set_access(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Path(id): Path<i64>,
    Json(access): Json<Access>,
) -> Result<Json<Account>, AppError> {
    not_yourself(&me, id)?;
    found(st.store.set_enabled(id, access.enabled).await?)?;
    tracing::info!(admin = %me.username, user_id = id, enabled = access.enabled, "access changed");
    account(&st, id).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RoleChange {
    role: Role,
}

async fn set_role(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Path(id): Path<i64>,
    Json(change): Json<RoleChange>,
) -> Result<Json<Account>, AppError> {
    not_yourself(&me, id)?;
    found(st.store.set_role(id, change.role).await?)?;
    tracing::info!(admin = %me.username, user_id = id, role = ?change.role, "role changed");
    account(&st, id).await
}

async fn remove(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    not_yourself(&me, id)?;
    found(st.store.delete_user(id).await?)?;
    tracing::info!(admin = %me.username, user_id = id, "account removed");
    Ok(StatusCode::NO_CONTENT)
}

async fn account(st: &AppState, id: i64) -> Result<Json<Account>, AppError> {
    st.store
        .account(id)
        .await?
        .map(Json)
        .ok_or(AppError::NotFound)
}
