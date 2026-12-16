//! HTTP-level tests against a real Postgres. Each `#[sqlx::test]` gets a fresh database.
//! Needs DATABASE_URL (see compose.yaml).

mod common;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use axum::response::Response;
use charsheet_server::config::BootstrapUser;
use charsheet_server::{AppState, Store, auth, build_router, prepare};
use common::*;
use sqlx::PgPool;

// ---------- health ----------

#[sqlx::test]
async fn version_is_public_and_names_the_build(pool: PgPool) {
    let app = app(pool).await;
    let res = app.get("/version", None).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(body(res).await, "test-release");
}

#[sqlx::test]
async fn healthz_ok(pool: PgPool) {
    let app = app(pool).await;
    let res = app.get("/healthz", None).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(body(res).await, "ok");
}

#[sqlx::test]
async fn healthz_reports_database_down_as_503(pool: PgPool) {
    let app = app(pool).await;
    app.pool.close().await;
    let res = app.get("/healthz", None).await;
    assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(body(res).await.contains("database is unavailable"));
}

// ---------- login page ----------

#[sqlx::test]
async fn login_page_renders_a_password_manager_friendly_form(pool: PgPool) {
    let app = app(pool).await;
    let res = app.get("/login?next=%2Fsheet%2F7", None).await;
    assert_eq!(res.status(), StatusCode::OK);
    let html = body(res).await;
    assert!(html.contains(r#"autocomplete="current-password""#));
    assert!(html.contains(r#"name="next" value="/sheet/7""#));
}

#[sqlx::test]
async fn login_page_drops_offsite_next(pool: PgPool) {
    let app = app(pool).await;
    let html = body(
        app.get("/login?next=https%3A%2F%2Fevil.example", None)
            .await,
    )
    .await;
    assert!(html.contains(r#"name="next" value="/""#));
}

// ---------- unauthenticated access ----------

#[sqlx::test]
async fn pages_redirect_to_login_keeping_the_destination(pool: PgPool) {
    let app = app(pool).await;
    let res = app.get("/sheet/5?tab=spells", None).await;
    assert_eq!(res.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&res), "/login?next=%2Fsheet%2F5%3Ftab%3Dspells");
}

#[sqlx::test]
async fn static_files_are_private_too(pool: PgPool) {
    let app = app(pool).await;
    assert_eq!(
        app.get("/app.js", None).await.status(),
        StatusCode::SEE_OTHER
    );
}

#[sqlx::test]
async fn api_returns_401_json(pool: PgPool) {
    let app = app(pool).await;
    let res = app.get("/api/v1/me", None).await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    assert!(body(res).await.contains("Not signed in"));
}

#[sqlx::test]
async fn bogus_cookie_is_rejected(pool: PgPool) {
    let app = app(pool).await;
    let res = app
        .get("/api/v1/me", Some("charsheet_session=forged"))
        .await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

// ---------- signing in ----------

#[sqlx::test]
async fn wrong_password_shows_error_and_keeps_username(pool: PgPool) {
    let app = app(pool).await;
    let res = app.login("Karsten", "nope", "/sheet/1").await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    assert!(res.headers().get(header::SET_COOKIE).is_none());
    let html = body(res).await;
    assert!(html.contains("Incorrect username or password."));
    assert!(html.contains(r#"value="Karsten""#));
    assert!(html.contains(r#"name="next" value="/sheet/1""#));
}

#[sqlx::test]
async fn unknown_user_gets_the_same_error(pool: PgPool) {
    let app = app(pool).await;
    let res = app.login("nobody", PASSWORD, "/").await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    assert!(body(res).await.contains("Incorrect username or password."));
}

#[sqlx::test]
async fn login_sets_a_hardened_cookie_and_redirects(pool: PgPool) {
    let app = app(pool).await;
    let res = app.login("  KARSTEN ", PASSWORD, "/sheet/9").await;
    assert_eq!(res.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&res), "/sheet/9");
    let c = set_cookie(&res);
    for attr in [
        "charsheet_session=",
        "HttpOnly",
        "Secure",
        "SameSite=Lax",
        "Path=/",
        "Max-Age=2592000",
    ] {
        assert!(c.contains(attr), "{attr} missing from {c}");
    }
}

#[sqlx::test]
async fn login_ignores_offsite_next(pool: PgPool) {
    let app = app(pool).await;
    let res = app.login("karsten", PASSWORD, "//evil.example").await;
    assert_eq!(location(&res), "/");
}

#[sqlx::test]
async fn insecure_cookie_only_when_configured(pool: PgPool) {
    let app = app_with(pool, false).await;
    let res = app.login("karsten", PASSWORD, "/").await;
    assert!(!set_cookie(&res).contains("Secure"));
}

#[sqlx::test]
async fn login_reports_database_down(pool: PgPool) {
    let app = app(pool).await;
    app.pool.close().await;
    let res = app.login("karsten", PASSWORD, "/").await;
    assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
}

#[sqlx::test]
async fn login_reports_database_failing_while_creating_session(pool: PgPool) {
    let app = app(pool).await;
    sqlx::query("DROP TABLE sessions")
        .execute(&app.pool)
        .await
        .unwrap();
    let res = app.login("karsten", PASSWORD, "/").await;
    assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
}

// ---------- signed in ----------

#[sqlx::test]
async fn session_unlocks_api_and_app(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;

    let res = app.get("/api/v1/me", Some(&cookie)).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert!(
        set_cookie(&res).contains("Max-Age=2592000"),
        "cookie lifetime refreshed"
    );
    assert_eq!(body(res).await, r#"{"role":"user","username":"karsten"}"#);

    assert_eq!(
        body(app.get("/", Some(&cookie)).await).await,
        "<html>spa</html>"
    );
    assert_eq!(
        body(app.get("/app.js", Some(&cookie)).await).await,
        "console.log(1)"
    );
    // Client-side routes fall back to the SPA shell.
    assert_eq!(
        body(app.get("/sheet/42", Some(&cookie)).await).await,
        "<html>spa</html>"
    );
}

#[sqlx::test]
async fn unknown_api_route_is_json_404_not_the_spa(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    let res = app.get("/api/v1/nope", Some(&cookie)).await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert!(body(res).await.contains("Not found."));
}

#[sqlx::test]
async fn sessions_slide_forward(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    sqlx::query("UPDATE sessions SET expires_at = now() + interval '1 minute'")
        .execute(&app.pool)
        .await
        .unwrap();
    assert_eq!(
        app.get("/api/v1/me", Some(&cookie)).await.status(),
        StatusCode::OK
    );
    let (days,): (f64,) = sqlx::query_as(
        "SELECT (EXTRACT(EPOCH FROM expires_at - now()) / 86400)::float8 FROM sessions",
    )
    .fetch_one(&app.pool)
    .await
    .unwrap();
    assert!(days > 29.9, "expiry pushed out to ~30 days, got {days}");
}

#[sqlx::test]
async fn expired_sessions_are_rejected_and_cleaned_up(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    sqlx::query("UPDATE sessions SET expires_at = now() - interval '1 second'")
        .execute(&app.pool)
        .await
        .unwrap();
    assert_eq!(
        app.get("/api/v1/me", Some(&cookie)).await.status(),
        StatusCode::UNAUTHORIZED
    );

    app.session().await; // a new login purges expired rows
    let (n,): (i64,) = sqlx::query_as("SELECT count(*) FROM sessions")
        .fetch_one(&app.pool)
        .await
        .unwrap();
    assert_eq!(n, 1);
}

#[sqlx::test]
async fn session_check_reports_database_down(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    app.pool.close().await;
    assert_eq!(
        app.get("/api/v1/me", Some(&cookie)).await.status(),
        StatusCode::SERVICE_UNAVAILABLE
    );
}

// ---------- logout ----------

#[sqlx::test]
async fn logout_kills_the_session(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    let res = app
        .send(
            Request::post("/logout")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await;
    assert_eq!(res.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&res), "/login");
    assert!(set_cookie(&res).contains("Max-Age=0"));
    assert_eq!(
        app.get("/api/v1/me", Some(&cookie)).await.status(),
        StatusCode::UNAUTHORIZED
    );
}

#[sqlx::test]
async fn logout_without_a_session_still_redirects(pool: PgPool) {
    let app = app(pool).await;
    let res = app
        .send(Request::post("/logout").body(Body::empty()).unwrap())
        .await;
    assert_eq!(res.status(), StatusCode::SEE_OTHER);
}

#[sqlx::test]
async fn logout_reports_database_down(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    app.pool.close().await;
    let res = app
        .send(
            Request::post("/logout")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await;
    assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
}

// ---------- cross-site protection ----------

async fn post_with_origin(app: &App, origin: &str) -> StatusCode {
    app.send(
        Request::post("/logout")
            .header(header::HOST, "sheet.example")
            .header(header::ORIGIN, origin)
            .body(Body::empty())
            .unwrap(),
    )
    .await
    .status()
}

#[sqlx::test]
async fn cross_site_posts_are_refused(pool: PgPool) {
    let app = app(pool).await;
    assert_eq!(
        post_with_origin(&app, "https://evil.example").await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(post_with_origin(&app, "null").await, StatusCode::FORBIDDEN);
    assert_eq!(
        post_with_origin(&app, "https://sheet.example").await,
        StatusCode::SEE_OTHER
    );
}

#[sqlx::test]
async fn origin_without_host_is_refused(pool: PgPool) {
    let app = app(pool).await;
    let res = app
        .send(
            Request::post("/logout")
                .header(header::ORIGIN, "https://sheet.example")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
    assert_eq!(res.status(), StatusCode::FORBIDDEN);
}

// ---------- startup ----------

#[sqlx::test(migrations = false)]
async fn prepare_migrates_and_bootstraps(pool: PgPool) {
    let dir = static_files();
    let mut cfg = config(&dir, true);
    cfg.bootstrap = Some(BootstrapUser {
        username: "Owner".into(),
        password_hash: auth::hash_password(PASSWORD),
    });
    let router = prepare(Store::new(pool.clone()), cfg.clone())
        .await
        .unwrap();
    let app = App {
        router,
        pool: pool.clone(),
        _static: dir,
    };
    assert_eq!(
        app.login("owner", PASSWORD, "/").await.status(),
        StatusCode::SEE_OTHER
    );

    // Running again (a redeploy) doesn't create a second user.
    let _ = prepare(Store::new(pool.clone()), cfg).await.unwrap();
    let (n,): (i64,) = sqlx::query_as("SELECT count(*) FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 1);
}

#[sqlx::test(migrations = false)]
async fn prepare_without_bootstrap(pool: PgPool) {
    let dir = static_files();
    let _ = prepare(Store::new(pool.clone()), config(&dir, true))
        .await
        .unwrap();
    let (n,): (i64,) = sqlx::query_as("SELECT count(*) FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[sqlx::test(migrations = false)]
async fn prepare_fails_cleanly_when_database_is_down(pool: PgPool) {
    let dir = static_files();
    pool.close().await;
    assert!(prepare(Store::new(pool), config(&dir, true)).await.is_err());
}

#[sqlx::test]
async fn bootstrap_skipped_when_users_exist(pool: PgPool) {
    let store = Store::new(pool);
    store.create_user("someone", "h").await.unwrap();
    let created = store
        .bootstrap(&BootstrapUser {
            username: "x".into(),
            password_hash: "h".into(),
        })
        .await
        .unwrap();
    assert!(!created);
}

#[tokio::test]
async fn connect_works_and_fails_fast() {
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL");
    Store::connect(&url).await.unwrap().ping().await.unwrap();
    assert!(
        Store::connect("postgres://nobody:nothing@127.0.0.1:1/none")
            .await
            .is_err()
    );
}

// ---- Security headers (SEC-9) ----------------------------------------------

fn header_str<'a>(res: &'a Response, name: &str) -> Option<&'a str> {
    res.headers().get(name).map(|v| v.to_str().unwrap())
}

#[sqlx::test]
async fn security_headers_on_every_kind_of_response(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    let responses = [
        app.get("/login", None).await,              // page
        app.get("/healthz", None).await,            // plain text
        app.get("/api/v1/me", None).await,          // 401 JSON
        app.get("/somewhere", None).await,          // redirect to login
        app.get("/api/v1/me", Some(&cookie)).await, // authenticated JSON
        app.login("karsten", "wrong", "/").await,   // failed sign-in
    ];
    for res in &responses {
        let csp = header_str(res, "content-security-policy").expect("CSP");
        assert!(csp.contains("default-src 'self'"), "{csp}");
        assert!(csp.contains("frame-ancestors 'none'"));
        assert!(csp.contains("upgrade-insecure-requests"));
        assert_eq!(header_str(res, "x-content-type-options"), Some("nosniff"));
        assert_eq!(header_str(res, "x-frame-options"), Some("DENY"));
        assert_eq!(header_str(res, "referrer-policy"), Some("same-origin"));
        assert_eq!(
            header_str(res, "cross-origin-opener-policy"),
            Some("same-origin")
        );
        assert_eq!(
            header_str(res, "cross-origin-resource-policy"),
            Some("same-origin")
        );
        assert!(
            header_str(res, "permissions-policy")
                .unwrap()
                .contains("camera=()")
        );
        assert_eq!(header_str(res, "cache-control"), Some("no-store"));
        assert!(
            header_str(res, "strict-transport-security")
                .unwrap()
                .contains("max-age=")
        );
    }
}

#[sqlx::test]
async fn no_hsts_or_upgrade_on_plain_http_dev(pool: PgPool) {
    let app = app_with(pool, false).await;
    let res = app.get("/login", None).await;
    assert_eq!(header_str(&res, "strict-transport-security"), None);
    let csp = header_str(&res, "content-security-policy").unwrap();
    assert!(!csp.contains("upgrade-insecure-requests"));
}

#[sqlx::test]
async fn csp_allows_exactly_the_apps_inline_bootstrap_script(pool: PgPool) {
    let dir = tempfile::tempdir().unwrap();
    let index = "<html><body><script>\n  boot();\n</script></body></html>";
    std::fs::write(dir.path().join("index.html"), index).unwrap();
    std::fs::create_dir_all(dir.path().join("_app/immutable")).unwrap();
    std::fs::write(dir.path().join("_app/immutable/a1b2.js"), "x()").unwrap();
    let store = Store::new(pool.clone());
    store
        .create_user("Karsten", &auth::hash_password(PASSWORD))
        .await
        .unwrap();
    let app = App {
        router: build_router(AppState::new(store, config(&dir, true))),
        pool,
        _static: dir,
    };
    let cookie = app.session().await;

    let page = app.get("/", Some(&cookie)).await;
    let csp = header_str(&page, "content-security-policy").unwrap();
    let expected = charsheet_server::security::inline_script_hashes(index);
    assert_eq!(expected.len(), 1);
    assert!(
        csp.contains(&format!("script-src 'self' {}", expected[0])),
        "{csp}"
    );
    assert!(!csp.contains("unsafe-eval"));

    // Content-hashed build assets are cacheable forever (but only privately).
    let asset = app.get("/_app/immutable/a1b2.js", Some(&cookie)).await;
    assert_eq!(asset.status(), StatusCode::OK);
    assert_eq!(
        header_str(&asset, "cache-control"),
        Some("private, max-age=31536000, immutable")
    );
}

// ---- Login rate limiting (AUTH-11) -----------------------------------------

use charsheet_server::ratelimit::{Limit, Policy};
use std::time::Duration;

async fn limited_app(pool: PgPool, window: Duration, client_ip_header: Option<&str>) -> App {
    let dir = static_files();
    let store = Store::new(pool.clone());
    store
        .create_user("Karsten", &auth::hash_password(PASSWORD))
        .await
        .unwrap();
    let mut cfg = config(&dir, true);
    cfg.client_ip_header = client_ip_header.map(str::to_owned);
    let policy = Policy {
        per_ip_and_user: Limit {
            max_failures: 2,
            window,
        },
        per_ip: Limit {
            max_failures: 10,
            window,
        },
        per_user: Limit {
            max_failures: 10,
            window,
        },
        max_entries: 1000,
    };
    App {
        router: build_router(AppState::with_login_policy(store, cfg, policy)),
        pool,
        _static: dir,
    }
}

fn login_request() -> axum::http::request::Builder {
    Request::post("/login").header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
}

fn login_body(username: &str, password: &str) -> Body {
    Body::from(
        serde_urlencoded::to_string([
            ("username", username),
            ("password", password),
            ("next", "/"),
        ])
        .unwrap(),
    )
}

async fn login_as_ip(app: &App, ip: &str, username: &str, password: &str) -> Response {
    let req = login_request()
        .header("x-real-ip", ip)
        .body(login_body(username, password))
        .unwrap();
    app.send(req).await
}

async fn login_from_peer(app: &App, peer: &str, username: &str, password: &str) -> Response {
    let mut req = login_request()
        .body(login_body(username, password))
        .unwrap();
    let addr: std::net::SocketAddr = peer.parse().unwrap();
    req.extensions_mut()
        .insert(axum::extract::ConnectInfo(addr));
    app.send(req).await
}

#[sqlx::test]
async fn repeated_failures_are_rate_limited_before_checking_the_password(pool: PgPool) {
    let app = limited_app(pool, Duration::from_secs(600), Some("x-real-ip")).await;
    for _ in 0..2 {
        let res = login_as_ip(&app, "198.51.100.1", "karsten", "wrong").await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    }
    // Even the right password is refused now (case-insensitive username).
    let res = login_as_ip(&app, "198.51.100.1", "KARSTEN", PASSWORD).await;
    assert_eq!(res.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(res.headers().get(header::SET_COOKIE).is_none());
    let retry: u64 = header_str(&res, "retry-after").unwrap().parse().unwrap();
    assert!((590..=600).contains(&retry), "{retry}");
    assert!(header_str(&res, "content-security-policy").is_some());
    let page = body(res).await;
    assert!(
        page.contains("Too many sign-in attempts. Please wait 10 minutes"),
        "{page}"
    );
    assert!(page.contains(r#"value="KARSTEN""#), "username kept");

    // Someone else (another IP) can still sign in to the same account.
    let other = login_as_ip(&app, "203.0.113.5", "karsten", PASSWORD).await;
    assert_eq!(other.status(), StatusCode::SEE_OTHER);
}

#[sqlx::test]
async fn rate_limit_uses_the_peer_address_without_a_trusted_header(pool: PgPool) {
    let app = limited_app(pool, Duration::from_secs(60), None).await;
    for _ in 0..2 {
        // A forged header is ignored: it doesn't spread the failures out.
        let mut req = login_request()
            .header("x-real-ip", "1.2.3.4")
            .body(login_body("karsten", "wrong"))
            .unwrap();
        let peer: std::net::SocketAddr = "192.0.2.1:4000".parse().unwrap();
        req.extensions_mut()
            .insert(axum::extract::ConnectInfo(peer));
        assert_eq!(app.send(req).await.status(), StatusCode::UNAUTHORIZED);
    }
    let blocked = login_from_peer(&app, "192.0.2.1:4001", "karsten", PASSWORD).await;
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(body(blocked).await.contains("Please wait 1 minute and"));
    let ok = login_from_peer(&app, "192.0.2.2:4000", "karsten", PASSWORD).await;
    assert_eq!(ok.status(), StatusCode::SEE_OTHER);
}

#[sqlx::test]
async fn a_successful_sign_in_resets_the_count(pool: PgPool) {
    let app = limited_app(pool, Duration::from_secs(600), Some("x-real-ip")).await;
    let ip = "198.51.100.9";
    assert_eq!(
        login_as_ip(&app, ip, "karsten", "wrong").await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        login_as_ip(&app, ip, "karsten", PASSWORD).await.status(),
        StatusCode::SEE_OTHER
    );
    assert_eq!(
        login_as_ip(&app, ip, "karsten", "wrong").await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        login_as_ip(&app, ip, "karsten", PASSWORD).await.status(),
        StatusCode::SEE_OTHER
    );
}

#[sqlx::test]
async fn fonts_are_public_and_cached_everything_else_needs_a_session(pool: PgPool) {
    let app = app(pool).await;
    // The sign-in page uses the fonts, so they load without a session…
    let res = app.get("/fonts/test-v1.woff2", None).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers()[header::CACHE_CONTROL],
        "public, max-age=31536000, immutable"
    );
    assert_eq!(body(res).await, "wOF2");
    // …but no other file does, and nothing else is cached.
    let res = app.get("/app.js", None).await;
    assert_eq!(res.status(), StatusCode::SEE_OTHER);
    assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
    let res = app.get("/fonts/missing.woff2", None).await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}
