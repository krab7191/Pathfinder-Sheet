//! HTTP-level tests against a real Postgres. Each `#[sqlx::test]` gets a fresh database.
//! Needs DATABASE_URL (see compose.yaml).

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use axum::response::Response;
use charsheet_server::config::BootstrapUser;
use charsheet_server::{AppState, Config, Store, auth, build_router, prepare};
use http_body_util::BodyExt;
use sqlx::PgPool;
use tempfile::TempDir;
use tower::ServiceExt;

const PASSWORD: &str = "correct horse battery staple";

struct App {
    router: Router,
    pool: PgPool,
    _static: TempDir,
}

fn config(static_dir: &TempDir, cookie_secure: bool) -> Config {
    Config {
        database_url: String::new(),
        static_dir: static_dir.path().to_owned(),
        cookie_secure,
        bootstrap: None,
    }
}

fn static_files() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("index.html"), "<html>spa</html>").unwrap();
    std::fs::write(dir.path().join("app.js"), "console.log(1)").unwrap();
    dir
}

async fn app_with(pool: PgPool, cookie_secure: bool) -> App {
    let dir = static_files();
    let store = Store::new(pool.clone());
    store
        .create_user("Karsten", &auth::hash_password(PASSWORD))
        .await
        .unwrap();
    let router = build_router(AppState::new(store, config(&dir, cookie_secure)));
    App {
        router,
        pool,
        _static: dir,
    }
}

async fn app(pool: PgPool) -> App {
    app_with(pool, true).await
}

impl App {
    async fn send(&self, req: Request<Body>) -> Response {
        self.router.clone().oneshot(req).await.unwrap()
    }

    async fn get(&self, uri: &str, cookie: Option<&str>) -> Response {
        let mut req = Request::get(uri);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::empty()).unwrap()).await
    }

    async fn login(&self, username: &str, password: &str, next: &str) -> Response {
        let body = serde_urlencoded::to_string([
            ("username", username),
            ("password", password),
            ("next", next),
        ])
        .unwrap();
        self.send(
            Request::post("/login")
                .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
    }

    /// Log in and return the `name=value` cookie pair.
    async fn session(&self) -> String {
        let res = self.login("karsten", PASSWORD, "/").await;
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        cookie_pair(&res)
    }
}

fn set_cookie(res: &Response) -> String {
    res.headers()
        .get(header::SET_COOKIE)
        .expect("Set-Cookie header")
        .to_str()
        .unwrap()
        .to_owned()
}

fn cookie_pair(res: &Response) -> String {
    set_cookie(res).split(';').next().unwrap().to_owned()
}

fn location(res: &Response) -> &str {
    res.headers()
        .get(header::LOCATION)
        .unwrap()
        .to_str()
        .unwrap()
}

async fn body(res: Response) -> String {
    String::from_utf8(res.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap()
}

// ---------- health ----------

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
    assert_eq!(body(res).await, r#"{"username":"karsten"}"#);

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
