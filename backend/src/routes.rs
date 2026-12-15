use std::net::SocketAddr;
use std::time::Instant;

use axum::extract::{ConnectInfo, Query, Request, State};
use axum::http::header::{HOST, ORIGIN, RETRY_AFTER};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Redirect, Response};
use axum::routing::{any, get, post};
use axum::{Extension, Form, Json, Router};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use serde::Deserialize;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::trace::TraceLayer;

use crate::AppState;
use crate::auth::{self, SESSION_COOKIE, SESSION_DAYS};
use crate::error::AppError;
use crate::html;
use crate::ratelimit;
use crate::security;
use crate::store::User;

pub fn build_router(state: AppState) -> Router {
    let static_dir = &state.config.static_dir;
    let spa = ServeDir::new(static_dir).fallback(ServeFile::new(static_dir.join("index.html")));

    let protected = Router::new()
        .route("/api/v1/me", get(me))
        .merge(crate::admin::routes(state.clone()))
        .route("/api/{*rest}", any(api_not_found))
        .fallback_service(spa)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            require_session,
        ));

    Router::new()
        .route("/healthz", get(healthz))
        .route("/version", get(version))
        .route("/login", get(login_form).post(login_submit))
        .route("/logout", post(logout))
        .merge(protected)
        .layer(middleware::from_fn(same_origin))
        .layer(middleware::from_fn_with_state(
            state.security_headers.clone(),
            security::apply,
        ))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

fn session_cookie(token: String, secure: bool) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE, token))
        .http_only(true)
        .secure(secure)
        .same_site(SameSite::Lax)
        .path("/")
        .max_age(time::Duration::days(SESSION_DAYS))
        .build()
}

async fn healthz(State(st): State<AppState>) -> Result<&'static str, AppError> {
    st.store.ping().await?;
    Ok("ok")
}

/// The running build, so a deploy can confirm the new release is live. Public:
/// a commit hash reveals nothing that isn't already in the public repository.
async fn version(State(st): State<AppState>) -> String {
    st.config.release.clone()
}

#[derive(Deserialize)]
struct NextQuery {
    next: Option<String>,
}

async fn login_form(Query(q): Query<NextQuery>) -> Html<String> {
    Html(html::login_page(
        auth::safe_next(q.next.as_deref()),
        "",
        None,
    ))
}

#[derive(Deserialize)]
struct LoginForm {
    username: String,
    password: String,
    next: Option<String>,
}

async fn login_submit(
    State(st): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    Form(form): Form<LoginForm>,
) -> Result<Response, AppError> {
    let peer = peer.map(|Extension(ConnectInfo(addr))| addr);
    // Shows which header a hosting proxy uses for the real client address, to
    // choose CLIENT_IP_HEADER (D22). Debug level: off unless RUST_LOG asks.
    tracing::debug!(
        ?peer,
        x_forwarded_for = ?headers.get("x-forwarded-for"),
        true_client_ip = ?headers.get("true-client-ip"),
        cf_connecting_ip = ?headers.get("cf-connecting-ip"),
        x_real_ip = ?headers.get("x-real-ip"),
        "sign-in client address candidates"
    );
    let ip = ratelimit::client_ip(&headers, peer, st.config.client_ip_header.as_deref());
    let who = auth::normalize_username(&form.username);
    let next = auth::safe_next(form.next.as_deref()).to_owned();
    // Checked before the (deliberately slow) password hash, so floods are cheap.
    if let Err(wait) = st.login_limiter.check(&ip, &who, Instant::now()) {
        tracing::warn!(%ip, user = %who, "sign-in rate limited");
        let minutes = wait.as_secs().div_ceil(60).max(1);
        let message = format!(
            "Too many sign-in attempts. Please wait {minutes} minute{} and try again.",
            if minutes == 1 { "" } else { "s" }
        );
        let page = html::login_page(&next, &form.username, Some(&message));
        let retry = wait.as_secs().max(1).to_string();
        return Ok((
            StatusCode::TOO_MANY_REQUESTS,
            [(RETRY_AFTER, retry)],
            Html(page),
        )
            .into_response());
    }

    let creds = st.store.user_credentials(&form.username).await?;
    let password = form.password;
    // argon2 is deliberately slow; keep it off the async worker threads.
    let user = tokio::task::spawn_blocking(move || match creds {
        Some((user, hash)) => auth::verify_password(&password, &hash).then_some(user),
        None => {
            auth::burn_verify(&password);
            None
        }
    })
    .await
    .expect("password check panicked");

    let Some(user) = user else {
        st.login_limiter.record_failure(&ip, &who, Instant::now());
        let page = html::login_page(
            &next,
            &form.username,
            Some("Incorrect username or password."),
        );
        return Ok((StatusCode::UNAUTHORIZED, Html(page)).into_response());
    };
    st.login_limiter.record_success(&ip, &who);
    let token = auth::new_session_token();
    st.store.create_session(user.id, &token).await?;
    tracing::info!(user = %user.username, "signed in");
    let jar = jar.add(session_cookie(token, st.config.cookie_secure));
    Ok((jar, Redirect::to(&next)).into_response())
}

async fn logout(State(st): State<AppState>, jar: CookieJar) -> Result<Response, AppError> {
    if let Some(c) = jar.get(SESSION_COOKIE) {
        st.store.delete_session(c.value()).await?;
    }
    let jar = jar.remove(Cookie::build(SESSION_COOKIE).path("/"));
    Ok((jar, Redirect::to("/login")).into_response())
}

/// Everything behind this needs a live session. API calls get 401 JSON; pages
/// get sent to the login form and come back afterwards.
async fn require_session(
    State(st): State<AppState>,
    jar: CookieJar,
    mut req: Request,
    next: Next,
) -> Result<Response, AppError> {
    let token = jar.get(SESSION_COOKIE).map(|c| c.value().to_owned());
    let user = match &token {
        Some(t) => st.store.touch_session(t).await?,
        None => None,
    };
    let (Some(user), Some(token)) = (user, token) else {
        return Ok(unauthenticated(&req));
    };
    req.extensions_mut().insert(user);
    let response = next.run(req).await;
    // Refresh the cookie's lifetime to match the sliding server-side expiry.
    let jar = jar.add(session_cookie(token, st.config.cookie_secure));
    Ok((jar, response).into_response())
}

fn unauthenticated(req: &Request) -> Response {
    let uri = req.uri();
    if uri.path().starts_with("/api/") {
        let body = Json(serde_json::json!({ "error": "Not signed in." }));
        return (StatusCode::UNAUTHORIZED, body).into_response();
    }
    let target = uri.path_and_query().map(|p| p.as_str()).unwrap_or("/");
    let query =
        serde_urlencoded::to_string([("next", target)]).expect("string pairs always encode");
    Redirect::to(&format!("/login?{query}")).into_response()
}

/// Refuse state-changing requests sent from another site (CSRF defence in
/// addition to `SameSite=Lax`). Requests without an `Origin` header are allowed.
async fn same_origin(req: Request, next: Next) -> Response {
    let safe = matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    if let (false, Some(origin)) = (safe, req.headers().get(ORIGIN)) {
        let origin_host = origin
            .to_str()
            .ok()
            .and_then(|o| o.split_once("://"))
            .map(|(_, host)| host);
        let host = req.headers().get(HOST).and_then(|h| h.to_str().ok());
        if origin_host.is_none() || origin_host != host {
            return (StatusCode::FORBIDDEN, "Cross-site request refused.").into_response();
        }
    }
    next.run(req).await
}

async fn me(Extension(user): Extension<User>) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "username": user.username, "role": user.role }))
}

async fn api_not_found() -> AppError {
    AppError::NotFound
}
