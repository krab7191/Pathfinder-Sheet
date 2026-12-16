//! Shared test harness: a router on a fresh database, plus request helpers.
#![allow(dead_code)] // each test crate uses a different subset

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use axum::response::Response;
use charsheet_server::{AppState, Config, Store, auth, build_router};
use http_body_util::BodyExt;
use sqlx::PgPool;
use tempfile::TempDir;
use tower::ServiceExt;

pub const PASSWORD: &str = "correct horse battery staple";

pub struct App {
    pub router: Router,
    pub pool: PgPool,
    pub _static: TempDir,
}

pub fn config(static_dir: &TempDir, cookie_secure: bool) -> Config {
    Config {
        database_url: String::new(),
        static_dir: static_dir.path().to_owned(),
        cookie_secure,
        bootstrap: None,
        client_ip_header: None,
        release: "test-release".into(),
    }
}

pub fn static_files() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("index.html"), "<html>spa</html>").unwrap();
    std::fs::write(dir.path().join("app.js"), "console.log(1)").unwrap();
    std::fs::create_dir(dir.path().join("fonts")).unwrap();
    std::fs::write(dir.path().join("fonts/test-v1.woff2"), "wOF2").unwrap();
    dir
}

pub async fn app_with(pool: PgPool, cookie_secure: bool) -> App {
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

pub async fn app(pool: PgPool) -> App {
    app_with(pool, true).await
}

impl App {
    pub async fn send(&self, req: Request<Body>) -> Response {
        self.router.clone().oneshot(req).await.unwrap()
    }

    pub async fn get(&self, uri: &str, cookie: Option<&str>) -> Response {
        let mut req = Request::get(uri);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        self.send(req.body(Body::empty()).unwrap()).await
    }

    pub async fn login(&self, username: &str, password: &str, next: &str) -> Response {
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
    pub async fn session(&self) -> String {
        let res = self.login("karsten", PASSWORD, "/").await;
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        cookie_pair(&res)
    }
}

pub fn set_cookie(res: &Response) -> String {
    res.headers()
        .get(header::SET_COOKIE)
        .expect("Set-Cookie header")
        .to_str()
        .unwrap()
        .to_owned()
}

pub fn cookie_pair(res: &Response) -> String {
    set_cookie(res).split(';').next().unwrap().to_owned()
}

pub fn location(res: &Response) -> &str {
    res.headers()
        .get(header::LOCATION)
        .unwrap()
        .to_str()
        .unwrap()
}

pub async fn body(res: Response) -> String {
    String::from_utf8(res.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap()
}
