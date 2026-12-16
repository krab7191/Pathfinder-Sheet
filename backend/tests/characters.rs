//! Characters: the owner's own CRUD, and that nobody else can touch them.
//! (docs/DECISIONS.md D26, RTM DATA-2, SEC-12..16)

mod common;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use axum::response::Response;
use common::*;
use serde_json::{Value, json};
use sqlx::PgPool;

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

    /// A second ordinary user with the same password; returns their session.
    async fn other_user(&self, username: &str) -> String {
        sqlx::query(
            "INSERT INTO users (username, password_hash)
             SELECT $1, password_hash FROM users WHERE username = 'karsten'",
        )
        .bind(username)
        .execute(&self.pool)
        .await
        .unwrap();
        let res = self.login(username, PASSWORD, "/").await;
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        cookie_pair(&res)
    }

    async fn create_character(&self, cookie: &str, data: Value) -> Value {
        let res = self
            .call(
                Method::POST,
                "/api/v1/characters",
                cookie,
                Some(json!({ "data": data })),
            )
            .await;
        assert_eq!(res.status(), StatusCode::CREATED);
        json_body(res).await
    }
}

async fn json_body(res: Response) -> Value {
    serde_json::from_str(&body(res).await).unwrap()
}

async fn error(res: Response) -> (StatusCode, String) {
    let status = res.status();
    let v = json_body(res).await;
    (status, v["error"].as_str().unwrap().to_owned())
}

fn uri(id: &Value) -> String {
    format!("/api/v1/characters/{}", id.as_str().unwrap())
}

// ---- The owner's own characters -------------------------------------------

#[sqlx::test]
async fn a_new_character_starts_blank_and_named(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    let res = app
        .call(Method::POST, "/api/v1/characters", &me, Some(json!({})))
        .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    let c = json_body(res).await;
    assert_eq!(c["name"], "Unnamed character");
    assert_eq!(c["data"], json!({}));
    assert_eq!(c["revision"], 1);
    let id = c["id"].as_str().unwrap();
    assert_eq!(id.len(), 36, "random UUID, not a sequence: {id}");
    assert!(c["created_at"].as_str().unwrap().ends_with('Z'));
    assert_eq!(c["created_at"], c["updated_at"]);
}

#[sqlx::test]
async fn create_list_read_save_delete(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    let first = app
        .create_character(
            &me,
            json!({"name": "  Harsko  ", "race": "Half-orc", "level": "Barbarian 5"}),
        )
        .await;
    assert_eq!(first["name"], "Harsko", "trimmed");
    let second = app.create_character(&me, json!({"name": ""})).await;
    assert_eq!(second["name"], "Unnamed character");

    // List: newest change first, summary fields only.
    let list = json_body(app.call(Method::GET, "/api/v1/characters", &me, None).await).await;
    let names: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Unnamed character", "Harsko"]);
    let harsko = &list[1];
    assert_eq!(harsko["race"], "Half-orc");
    assert_eq!(harsko["level"], "Barbarian 5");
    assert!(harsko.get("data").is_none(), "lists never carry the sheet");

    // Read.
    let read = json_body(app.call(Method::GET, &uri(&first["id"]), &me, None).await).await;
    assert_eq!(read, first);

    // Save: the revision moves on and the name follows the sheet.
    let res = app
        .call(
            Method::PUT,
            &uri(&first["id"]),
            &me,
            Some(json!({"revision": 1, "data": {"name": "Harsko the Red", "race": "Half-orc"}})),
        )
        .await;
    assert_eq!(res.status(), StatusCode::OK);
    let saved = json_body(res).await;
    assert_eq!(saved["revision"], 2);
    assert_eq!(saved["name"], "Harsko the Red");
    assert_eq!(saved["created_at"], first["created_at"]);

    // Delete, then it's gone.
    let res = app
        .call(Method::DELETE, &uri(&first["id"]), &me, None)
        .await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    let res = app.call(Method::GET, &uri(&first["id"]), &me, None).await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    let res = app
        .call(Method::DELETE, &uri(&first["id"]), &me, None)
        .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

#[sqlx::test]
async fn long_names_are_cut_to_100_characters(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    let c = app
        .create_character(&me, json!({"name": "é".repeat(150)}))
        .await;
    assert_eq!(c["name"].as_str().unwrap().chars().count(), 100);
    let c = app.create_character(&me, json!({"name": 42})).await;
    assert_eq!(c["name"], "42", "non-text names still show something");
}

#[sqlx::test]
async fn a_stale_save_is_refused_instead_of_overwriting(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    let c = app.create_character(&me, json!({"name": "A"})).await;
    let save = |rev: i64, name: &str| json!({"revision": rev, "data": {"name": name}});

    // Tab 1 saves revision 1 → 2.
    let res = app
        .call(Method::PUT, &uri(&c["id"]), &me, Some(save(1, "tab one")))
        .await;
    assert_eq!(res.status(), StatusCode::OK);
    // Tab 2 still thinks it's on revision 1.
    let (status, msg) = error(
        app.call(Method::PUT, &uri(&c["id"]), &me, Some(save(1, "tab two")))
            .await,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(msg.contains("changed somewhere else"), "{msg}");
    let now = json_body(app.call(Method::GET, &uri(&c["id"]), &me, None).await).await;
    assert_eq!(now["data"]["name"], "tab one", "the newer save survived");
    assert_eq!(now["revision"], 2);
}

#[sqlx::test]
async fn imports_drop_the_old_sites_storage_fields(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    let legacy = json!({
        "_id": "52a1c0ffee", "__v": 0, "user": {"id": "1234", "displayName": "Someone Else"},
        "name": "Harsko", "skills": {"climb": {"ranks": "5"}}, "notes": "kept as is"
    });
    let c = app.create_character(&me, legacy).await;
    assert_eq!(
        c["data"],
        json!({"name": "Harsko", "skills": {"climb": {"ranks": "5"}}, "notes": "kept as is"})
    );
}

#[sqlx::test]
async fn bad_requests_are_explained(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    let c = app.create_character(&me, json!({})).await;

    let (status, msg) = error(
        app.call(
            Method::POST,
            "/api/v1/characters",
            &me,
            Some(json!({"data": [1, 2]})),
        )
        .await,
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(msg, "A character sheet must be a JSON object.");

    let res = app
        .call(
            Method::PUT,
            &uri(&c["id"]),
            &me,
            Some(json!({"revision": 1, "data": "x"})),
        )
        .await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // The owner can't be chosen by the request (SEC-12).
    let res = app
        .call(
            Method::POST,
            "/api/v1/characters",
            &me,
            Some(json!({"data": {}, "owner_id": 1})),
        )
        .await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // Too big.
    let huge = json!({"data": {"notes": "x".repeat(300 * 1024)}});
    let res = app
        .call(Method::POST, "/api/v1/characters", &me, Some(huge))
        .await;
    assert_eq!(res.status(), StatusCode::PAYLOAD_TOO_LARGE);
}

#[sqlx::test]
async fn each_account_has_a_cap(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    sqlx::query(
        "INSERT INTO characters (owner_id, data)
         SELECT u.id, '{}' FROM users u, generate_series(1, 200) WHERE u.username = 'karsten'",
    )
    .execute(&app.pool)
    .await
    .unwrap();
    let (status, msg) = error(
        app.call(Method::POST, "/api/v1/characters", &me, Some(json!({})))
            .await,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(msg.contains("maximum of 200"), "{msg}");
}

#[sqlx::test]
async fn signed_out_requests_are_refused(pool: PgPool) {
    let app = app(pool).await;
    let res = app.get("/api/v1/characters", None).await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[sqlx::test]
async fn removing_an_account_removes_its_characters(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    app.create_character(&me, json!({"name": "A"})).await;
    sqlx::query("DELETE FROM users WHERE username = 'karsten'")
        .execute(&app.pool)
        .await
        .unwrap();
    let (left,): (i64,) = sqlx::query_as("SELECT count(*) FROM characters")
        .fetch_one(&app.pool)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test]
async fn database_outage_is_reported_not_hidden(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    sqlx::query("ALTER TABLE characters RENAME COLUMN data TO data_gone")
        .execute(&app.pool)
        .await
        .unwrap();
    for (method, path, body) in [
        (Method::GET, "/api/v1/characters".to_owned(), None),
        (
            Method::POST,
            "/api/v1/characters".to_owned(),
            Some(json!({})),
        ),
    ] {
        let res = app.call(method, &path, &me, body).await;
        assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE, "{path}");
    }
}

// ---- Isolation (SEC-12..15) -----------------------------------------------

/// Every character route, as a request against a given id.
fn every_route(id: &str) -> Vec<(Method, String, Option<Value>)> {
    let one = format!("/api/v1/characters/{id}");
    vec![
        (Method::GET, one.clone(), None),
        (
            Method::PUT,
            one.clone(),
            Some(json!({"revision": 1, "data": {"name": "pwned"}})),
        ),
        (Method::DELETE, one, None),
    ]
}

#[sqlx::test]
async fn nobody_else_can_reach_your_characters(pool: PgPool) {
    let app = app(pool).await;
    let owner = app.session().await;
    let c = app
        .create_character(&owner, json!({"name": "Harsko", "notes": "secret"}))
        .await;
    let id = c["id"].as_str().unwrap();

    let mallory = app.other_user("mallory").await;
    // An admin too: managing accounts gives no access to sheets (SEC-13).
    let admin = app.other_user("root").await;
    sqlx::query("UPDATE users SET role = 'admin' WHERE username = 'root'")
        .execute(&app.pool)
        .await
        .unwrap();

    // A random id that exists for nobody must look exactly like someone else's.
    let nobody = "6f1d1a4e-8f3b-4c55-9d6e-0b7c1e2a3f40";
    for intruder in [&mallory, &admin] {
        for target in [id, nobody] {
            for (method, path, body) in every_route(target) {
                let label = format!("{method} {path}");
                let (status, msg) = error(app.call(method, &path, intruder, body).await).await;
                assert_eq!(
                    (status, msg.as_str()),
                    (StatusCode::NOT_FOUND, "Not found."),
                    "{label}"
                );
            }
        }
        let list = json_body(
            app.call(Method::GET, "/api/v1/characters", intruder, None)
                .await,
        )
        .await;
        assert_eq!(list, json!([]), "lists show only your own");
    }

    // Nothing changed for the owner.
    let after = json_body(app.call(Method::GET, &uri(&c["id"]), &owner, None).await).await;
    assert_eq!(after, c);
}

#[sqlx::test]
async fn ids_that_arent_uuids_are_just_not_found(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    for bad in [
        "1",
        "0",
        "-1",
        "abc",
        "%2e%2e",
        "6f1d1a4e8f3b4c559d6e0b7c1e2a3f4",
    ] {
        for (method, path, body) in every_route(bad) {
            let res = app.call(method, &path, &me, body).await;
            assert_eq!(res.status(), StatusCode::NOT_FOUND, "{path}");
        }
    }
}

// ---- Row-level security, the second wall (SEC-16) --------------------------

#[sqlx::test]
async fn row_level_security_hides_other_owners_even_without_a_where_clause(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    let mallory = app.other_user("mallory").await;
    app.create_character(&me, json!({"name": "mine"})).await;
    app.create_character(&mallory, json!({"name": "theirs"}))
        .await;
    let (karsten,): (i64,) = sqlx::query_as("SELECT id FROM users WHERE username = 'karsten'")
        .fetch_one(&app.pool)
        .await
        .unwrap();

    // Deliberately careless queries, as the app's scoped role.
    let mut tx = app.pool.begin().await.unwrap();
    sqlx::query("SELECT set_config('charsheet.user_id', $1, true)")
        .bind(karsten.to_string())
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("SET LOCAL ROLE charsheet_owner_scoped")
        .execute(&mut *tx)
        .await
        .unwrap();
    let names: Vec<(String,)> = sqlx::query_as("SELECT name FROM characters ORDER BY name")
        .fetch_all(&mut *tx)
        .await
        .unwrap();
    assert_eq!(names, [("mine".to_owned(),)]);
    let touched = sqlx::query("UPDATE characters SET data = '{\"name\": \"pwned\"}'")
        .execute(&mut *tx)
        .await
        .unwrap()
        .rows_affected();
    assert_eq!(touched, 1, "only my own row");
    let deleted = sqlx::query("DELETE FROM characters")
        .execute(&mut *tx)
        .await
        .unwrap()
        .rows_affected();
    assert_eq!(deleted, 1, "only my own row");
    // Can't plant a character on someone else.
    let planted = sqlx::query(
        "INSERT INTO characters (owner_id, data)
         SELECT id, '{}' FROM users WHERE username = 'mallory'",
    )
    .execute(&mut *tx)
    .await;
    assert!(planted.is_err(), "RLS WITH CHECK refuses other owners");
    tx.rollback().await.unwrap();

    // With no user set, the scoped role sees nothing at all.
    let mut tx = app.pool.begin().await.unwrap();
    sqlx::query("SET LOCAL ROLE charsheet_owner_scoped")
        .execute(&mut *tx)
        .await
        .unwrap();
    let (n,): (i64,) = sqlx::query_as("SELECT count(*) FROM characters")
        .fetch_one(&mut *tx)
        .await
        .unwrap();
    assert_eq!(n, 0);
    tx.rollback().await.unwrap();

    // Mallory's character is untouched.
    let (theirs,): (i64,) = sqlx::query_as("SELECT count(*) FROM characters WHERE name = 'theirs'")
        .fetch_one(&app.pool)
        .await
        .unwrap();
    assert_eq!(theirs, 1);
}

#[sqlx::test]
async fn the_scoped_role_has_no_way_around_the_policy(pool: PgPool) {
    let (superuser, bypass, login): (bool, bool, bool) = sqlx::query_as(
        "SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles
         WHERE rolname = 'charsheet_owner_scoped'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((superuser, bypass, login), (false, false, false));
    let (enabled, forced): (bool, bool) = sqlx::query_as(
        "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'characters'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(enabled && forced);
}

#[sqlx::test]
async fn lists_order_by_the_exact_change_time_not_the_displayed_second(pool: PgPool) {
    let app = app(pool).await;
    let me = app.session().await;
    // Three changes inside the same second. Ids ascend oldest → newest, so a
    // sort that only sees whole seconds (and falls back to id) gets it wrong.
    sqlx::query(
        "INSERT INTO characters (id, owner_id, data, updated_at)
         SELECT i::uuid, u.id, jsonb_build_object('name', n), t::timestamptz
         FROM users u, (VALUES
             ('00000000-0000-4000-8000-000000000002', 'middle', '2026-01-01 10:00:00.5+00'),
             ('00000000-0000-4000-8000-000000000003', 'newest', '2026-01-01 10:00:00.9+00'),
             ('00000000-0000-4000-8000-000000000001', 'oldest', '2026-01-01 10:00:00.1+00')
         ) v(i, n, t)
         WHERE u.username = 'karsten'",
    )
    .execute(&app.pool)
    .await
    .unwrap();
    let list = json_body(app.call(Method::GET, "/api/v1/characters", &me, None).await).await;
    let names: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["newest", "middle", "oldest"]);
}
