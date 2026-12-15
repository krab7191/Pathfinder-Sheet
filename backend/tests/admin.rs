//! Admin page API: roles, account lifecycle, and that nobody else can reach it.
//! (docs/DECISIONS.md D24, RTM AUTH-14..18, AUTH-22, SEC-13)

mod common;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use axum::response::Response;
use common::*;
use serde_json::{Value, json};
use sqlx::PgPool;

/// The common app, with Karsten promoted to admin.
async fn admin_app(pool: PgPool) -> App {
    let app = app(pool).await;
    sqlx::query("UPDATE users SET role = 'admin' WHERE username = 'karsten'")
        .execute(&app.pool)
        .await
        .unwrap();
    app
}

impl App {
    async fn call(&self, method: Method, uri: &str, cookie: &str, body: Option<Value>) -> Response {
        let req = Request::builder()
            .method(method)
            .uri(uri)
            .header(header::COOKIE, cookie);
        let req = match body {
            Some(b) => req
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(b.to_string())),
            None => req.body(Body::empty()),
        };
        self.send(req.unwrap()).await
    }

    /// Create an account through the API; returns (id, password).
    async fn create(&self, admin: &str, username: &str) -> (i64, String) {
        let res = self
            .call(
                Method::POST,
                "/api/v1/admin/users",
                admin,
                Some(json!({ "username": username })),
            )
            .await;
        assert_eq!(res.status(), StatusCode::CREATED);
        let v = json_body(res).await;
        (
            v["account"]["id"].as_i64().unwrap(),
            v["password"].as_str().unwrap().to_owned(),
        )
    }

    async fn sign_in(&self, username: &str, password: &str) -> Option<String> {
        let res = self.login(username, password, "/").await;
        (res.status() == StatusCode::SEE_OTHER).then(|| cookie_pair(&res))
    }
}

async fn json_body(res: Response) -> Value {
    serde_json::from_str(&body(res).await).unwrap()
}

async fn status_and_error(res: Response) -> (StatusCode, String) {
    let status = res.status();
    let v = json_body(res).await;
    (status, v["error"].as_str().unwrap_or_default().to_owned())
}

// ---------- who can reach it ----------

#[sqlx::test]
async fn me_reports_the_role(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    let v = json_body(app.get("/api/v1/me", Some(&cookie)).await).await;
    assert_eq!(v, json!({ "username": "karsten", "role": "user" }));

    // A promotion shows up on the next request of the same session.
    sqlx::query("UPDATE users SET role = 'admin'")
        .execute(&app.pool)
        .await
        .unwrap();
    let v = json_body(app.get("/api/v1/me", Some(&cookie)).await).await;
    assert_eq!(v["role"], "admin");
}

#[sqlx::test]
async fn ordinary_users_cannot_tell_the_admin_api_exists(pool: PgPool) {
    let app = app(pool).await;
    let cookie = app.session().await;
    let nonexistent = app.get("/api/v1/no-such-thing", Some(&cookie)).await;
    let expected = (nonexistent.status(), body(nonexistent).await);

    for (method, uri, payload) in [
        (Method::GET, "/api/v1/admin/users", None),
        (
            Method::POST,
            "/api/v1/admin/users",
            Some(json!({ "username": "sneaky" })),
        ),
        (Method::POST, "/api/v1/admin/users/1/password", None),
        (
            Method::PUT,
            "/api/v1/admin/users/1/access",
            Some(json!({ "enabled": false })),
        ),
        (
            Method::PUT,
            "/api/v1/admin/users/1/role",
            Some(json!({ "role": "admin" })),
        ),
        (Method::DELETE, "/api/v1/admin/users/1", None),
    ] {
        let res = app.call(method.clone(), uri, &cookie, payload).await;
        assert_eq!((res.status(), body(res).await), expected, "{method} {uri}");
    }
    // Nothing happened: no new user, Karsten still a plain user.
    let users: Vec<(String, String)> =
        sqlx::query_as("SELECT username, role::text FROM users ORDER BY id")
            .fetch_all(&app.pool)
            .await
            .unwrap();
    assert_eq!(users, vec![("karsten".into(), "user".into())]);
}

#[sqlx::test]
async fn signed_out_visitors_get_401(pool: PgPool) {
    let app = admin_app(pool).await;
    let res = app.get("/api/v1/admin/users", None).await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[sqlx::test]
async fn admin_actions_from_other_sites_are_refused(pool: PgPool) {
    let app = admin_app(pool).await;
    let cookie = app.session().await;
    let req = Request::post("/api/v1/admin/users")
        .header(header::COOKIE, &cookie)
        .header(header::HOST, "sheet.example")
        .header(header::ORIGIN, "https://evil.example")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(r#"{"username":"planted"}"#))
        .unwrap();
    assert_eq!(app.send(req).await.status(), StatusCode::FORBIDDEN);
}

// ---------- the flow: add a user, hand over the password, they sign in ----------

#[sqlx::test]
async fn admin_adds_a_user_who_can_sign_in_with_the_generated_password(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;

    let res = app
        .call(
            Method::POST,
            "/api/v1/admin/users",
            &admin,
            Some(json!({ "username": "  Tester " })),
        )
        .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    let v = json_body(res).await;
    let password = v["password"].as_str().unwrap();
    assert_eq!(password.len(), 19, "like k7xq-m2pd-9wzr-c4tn");
    let account = &v["account"];
    assert_eq!(account["username"], "tester");
    assert_eq!(account["role"], "user");
    assert_eq!(account["disabled"], false);
    assert_eq!(account["sessions"], 0);
    assert!(account["created_at"].as_str().unwrap().ends_with('Z'));

    let tester = app.sign_in("tester", password).await.expect("signs in");
    let me = json_body(app.get("/api/v1/me", Some(&tester)).await).await;
    assert_eq!(me, json!({ "username": "tester", "role": "user" }));

    // The list shows both, never a password or hash, and counts live sessions.
    let list = json_body(app.get("/api/v1/admin/users", Some(&admin)).await).await;
    let names: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["username"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["karsten", "tester"]);
    assert_eq!(list[1]["sessions"], 1);
    let raw = list.to_string();
    assert!(
        !raw.contains("argon2") && !raw.contains("password"),
        "{raw}"
    );

    // The plain password was never stored.
    let stored: String =
        sqlx::query_scalar("SELECT password_hash FROM users WHERE username = 'tester'")
            .fetch_one(&app.pool)
            .await
            .unwrap();
    assert!(stored.starts_with("$argon2id$") && !stored.contains(password));
}

#[sqlx::test]
async fn admins_can_create_admins(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let res = app
        .call(
            Method::POST,
            "/api/v1/admin/users",
            &admin,
            Some(json!({ "username": "deputy", "role": "admin" })),
        )
        .await;
    let v = json_body(res).await;
    assert_eq!(v["account"]["role"], "admin");
    let deputy = app
        .sign_in("deputy", v["password"].as_str().unwrap())
        .await
        .unwrap();
    assert_eq!(
        app.get("/api/v1/admin/users", Some(&deputy)).await.status(),
        StatusCode::OK
    );
}

#[sqlx::test]
async fn bad_usernames_and_duplicates_are_explained(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let create = |name: &'static str| {
        app.call(
            Method::POST,
            "/api/v1/admin/users",
            &admin,
            Some(json!({ "username": name })),
        )
    };

    let (status, error) = status_and_error(create("x").await).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(error, "Usernames are 3 to 32 characters long.");

    let (status, error) = status_and_error(create("two words").await).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(error.contains("letters, digits"), "{error}");

    app.create(&admin, "kai").await;
    let (status, error) = status_and_error(create("KAI").await).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error, "That username is already taken.");

    // Unknown fields are rejected, not silently ignored.
    let res = app
        .call(
            Method::POST,
            "/api/v1/admin/users",
            &admin,
            Some(json!({ "username": "eve", "is_admin": true })),
        )
        .await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);
}

// ---------- cancelling and restoring access ----------

#[sqlx::test]
async fn resetting_a_password_signs_them_out_everywhere(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let (id, old) = app.create(&admin, "tester").await;
    let tester = app.sign_in("tester", &old).await.unwrap();

    let res = app
        .call(
            Method::POST,
            &format!("/api/v1/admin/users/{id}/password"),
            &admin,
            None,
        )
        .await;
    assert_eq!(res.status(), StatusCode::OK);
    let new = json_body(res).await["password"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_ne!(new, old);

    assert_eq!(
        app.get("/api/v1/me", Some(&tester)).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert!(app.sign_in("tester", &old).await.is_none());
    assert!(app.sign_in("tester", &new).await.is_some());
}

#[sqlx::test]
async fn disabling_cuts_access_immediately_and_can_be_undone(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let (id, password) = app.create(&admin, "tester").await;
    let tester = app.sign_in("tester", &password).await.unwrap();
    let access = format!("/api/v1/admin/users/{id}/access");

    let res = app
        .call(
            Method::PUT,
            &access,
            &admin,
            Some(json!({ "enabled": false })),
        )
        .await;
    let account = json_body(res).await;
    assert_eq!(account["disabled"], true);
    assert_eq!(account["sessions"], 0);

    // Their very next request fails, and signing in looks like a wrong password.
    assert_eq!(
        app.get("/api/v1/me", Some(&tester)).await.status(),
        StatusCode::UNAUTHORIZED
    );
    let res = app.login("tester", &password, "/").await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    assert!(body(res).await.contains("Incorrect username or password."));

    // Disabling twice is harmless; enabling restores the same password.
    app.call(
        Method::PUT,
        &access,
        &admin,
        Some(json!({ "enabled": false })),
    )
    .await;
    let res = app
        .call(
            Method::PUT,
            &access,
            &admin,
            Some(json!({ "enabled": true })),
        )
        .await;
    assert_eq!(json_body(res).await["disabled"], false);
    assert!(app.sign_in("tester", &password).await.is_some());
}

#[sqlx::test]
async fn a_session_for_a_disabled_account_is_refused_even_if_it_survived(pool: PgPool) {
    // Defence in depth: even if a session row outlived the disable, it's dead.
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let (_, password) = app.create(&admin, "tester").await;
    let tester = app.sign_in("tester", &password).await.unwrap();
    sqlx::query("UPDATE users SET disabled_at = now() WHERE username = 'tester'")
        .execute(&app.pool)
        .await
        .unwrap();
    assert_eq!(
        app.get("/api/v1/me", Some(&tester)).await.status(),
        StatusCode::UNAUTHORIZED
    );
}

#[sqlx::test]
async fn roles_can_be_changed(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let (id, password) = app.create(&admin, "tester").await;
    let tester = app.sign_in("tester", &password).await.unwrap();
    let role = format!("/api/v1/admin/users/{id}/role");

    let res = app
        .call(Method::PUT, &role, &admin, Some(json!({ "role": "admin" })))
        .await;
    assert_eq!(json_body(res).await["role"], "admin");
    // Takes effect on their next request, no new sign-in needed.
    assert_eq!(
        app.get("/api/v1/admin/users", Some(&tester)).await.status(),
        StatusCode::OK
    );

    app.call(Method::PUT, &role, &admin, Some(json!({ "role": "user" })))
        .await;
    assert_eq!(
        app.get("/api/v1/admin/users", Some(&tester)).await.status(),
        StatusCode::NOT_FOUND
    );

    let res = app
        .call(Method::PUT, &role, &admin, Some(json!({ "role": "owner" })))
        .await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test]
async fn removing_a_user_deletes_the_account_and_its_sessions(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let (id, password) = app.create(&admin, "tester").await;
    let tester = app.sign_in("tester", &password).await.unwrap();
    let uri = format!("/api/v1/admin/users/{id}");

    let res = app.call(Method::DELETE, &uri, &admin, None).await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        app.get("/api/v1/me", Some(&tester)).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert!(app.sign_in("tester", &password).await.is_none());
    let sessions: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions WHERE user_id = $1")
        .bind(id)
        .fetch_one(&app.pool)
        .await
        .unwrap();
    assert_eq!(sessions, 0);

    let again = app.call(Method::DELETE, &uri, &admin, None).await;
    assert_eq!(again.status(), StatusCode::NOT_FOUND);
    // The username is free again.
    app.create(&admin, "tester").await;
}

#[sqlx::test]
async fn admins_cannot_lock_themselves_out(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    let me: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'karsten'")
        .fetch_one(&app.pool)
        .await
        .unwrap();
    for (method, uri, payload) in [
        (
            Method::POST,
            format!("/api/v1/admin/users/{me}/password"),
            None,
        ),
        (
            Method::PUT,
            format!("/api/v1/admin/users/{me}/access"),
            Some(json!({ "enabled": false })),
        ),
        (
            Method::PUT,
            format!("/api/v1/admin/users/{me}/role"),
            Some(json!({ "role": "user" })),
        ),
        (Method::DELETE, format!("/api/v1/admin/users/{me}"), None),
    ] {
        let (status, error) =
            status_and_error(app.call(method.clone(), &uri, &admin, payload).await).await;
        assert_eq!(status, StatusCode::CONFLICT, "{method} {uri}");
        assert!(error.contains("your own account"), "{error}");
    }
    // Still an admin, still signed in.
    assert_eq!(
        app.get("/api/v1/admin/users", Some(&admin)).await.status(),
        StatusCode::OK
    );
}

#[sqlx::test]
async fn unknown_accounts_are_404(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    for (method, uri, payload) in [
        (Method::POST, "/api/v1/admin/users/999999/password", None),
        (
            Method::PUT,
            "/api/v1/admin/users/999999/access",
            Some(json!({ "enabled": true })),
        ),
        (
            Method::PUT,
            "/api/v1/admin/users/999999/role",
            Some(json!({ "role": "user" })),
        ),
        (Method::DELETE, "/api/v1/admin/users/999999", None),
    ] {
        let (status, error) =
            status_and_error(app.call(method.clone(), uri, &admin, payload).await).await;
        assert_eq!(
            (status, error.as_str()),
            (StatusCode::NOT_FOUND, "Not found."),
            "{method} {uri}"
        );
    }
}

#[sqlx::test]
async fn database_outage_is_reported_not_hidden(pool: PgPool) {
    let app = admin_app(pool).await;
    let admin = app.session().await;
    // Break the users listing without breaking the session check.
    sqlx::query("ALTER TABLE users RENAME COLUMN created_at TO created")
        .execute(&app.pool)
        .await
        .unwrap();
    let (status, error) =
        status_and_error(app.get("/api/v1/admin/users", Some(&admin)).await).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(error.contains("database"), "{error}");
}

#[sqlx::test]
async fn the_bootstrap_user_is_an_admin(pool: PgPool) {
    use charsheet_server::config::BootstrapUser;
    let dir = static_files();
    let mut cfg = config(&dir, true);
    cfg.bootstrap = Some(BootstrapUser {
        username: "Owner".into(),
        password_hash: charsheet_server::auth::hash_password(PASSWORD),
    });
    let router = charsheet_server::prepare(charsheet_server::Store::new(pool.clone()), cfg)
        .await
        .unwrap();
    let app = App {
        router,
        pool,
        _static: dir,
    };
    let cookie = app.sign_in("owner", PASSWORD).await.unwrap();
    let me = json_body(app.get("/api/v1/me", Some(&cookie)).await).await;
    assert_eq!(me["role"], "admin");
}
