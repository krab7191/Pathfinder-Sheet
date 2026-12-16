//! Character API (docs/DECISIONS.md D26, RTM SEC-12, SEC-14, SEC-15).
//!
//! The owner always comes from the session, never from the request. Anything
//! that isn't the caller's, whether it exists or not, is an identical 404, and
//! that includes admins (SEC-13).

use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Extension, Json, Router};
use serde::Deserialize;
use serde_json::{Map, Value};
use sqlx::types::Uuid;

use crate::AppState;
use crate::error::AppError;
use crate::store::{Character, CharacterSummary, Saved, User};

/// Generous for a sheet (a full spellcaster is ~30 KB), small enough to keep
/// one request from hogging the free database.
pub const MAX_BODY_BYTES: usize = 256 * 1024;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/characters", get(list).post(create))
        .route(
            "/api/v1/characters/{id}",
            get(read).put(save).delete(remove),
        )
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
}

/// Ids that don't parse are just ids that don't exist.
fn parse_id(id: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(id).map_err(|_| AppError::NotFound)
}

/// Keys that describe where a sheet *was* stored, not the sheet. The old app put
/// its database id and the owner's profile in the document; both go, so an
/// import can't smuggle in someone else's identity.
const STORAGE_KEYS: [&str; 5] = ["_id", "__v", "user", "$resolved", "$promise"];

/// The sheet document a request carries: a JSON object, minus storage keys.
fn sheet(data: Option<Value>) -> Result<Value, AppError> {
    let mut map = match data {
        None => Map::new(),
        Some(Value::Object(map)) => map,
        Some(_) => {
            return Err(AppError::Invalid(
                "A character sheet must be a JSON object.",
            ));
        }
    };
    for key in STORAGE_KEYS {
        map.remove(key);
    }
    Ok(Value::Object(map))
}

async fn list(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
) -> Result<Json<Vec<CharacterSummary>>, AppError> {
    Ok(Json(st.store.list_characters(me.id).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewCharacter {
    /// Omitted for a blank sheet; present when importing.
    data: Option<Value>,
}

async fn create(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Json(new): Json<NewCharacter>,
) -> Result<Response, AppError> {
    let data = sheet(new.data)?;
    let Some(created) = st.store.create_character(me.id, &data).await? else {
        return Err(AppError::Conflict(TOO_MANY));
    };
    tracing::info!(user = %me.username, character = %created.id, "character created");
    Ok((StatusCode::CREATED, Json(created)).into_response())
}

/// Kept in step with `MAX_CHARACTERS` by a unit test.
const TOO_MANY: &str = "You have the maximum of 200 characters. Delete one to make room.";

async fn read(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Path(id): Path<String>,
) -> Result<Json<Character>, AppError> {
    let id = parse_id(&id)?;
    st.store
        .character(me.id, id)
        .await?
        .map(Json)
        .ok_or(AppError::NotFound)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Save {
    /// The revision this edit was based on.
    revision: i32,
    data: Value,
}

async fn save(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Path(id): Path<String>,
    Json(save): Json<Save>,
) -> Result<Json<Character>, AppError> {
    let id = parse_id(&id)?;
    let data = sheet(Some(save.data))?;
    match st
        .store
        .save_character(me.id, id, save.revision, &data)
        .await?
    {
        Saved::Ok(c) => Ok(Json(c)),
        Saved::Stale(_) => Err(AppError::Conflict(
            "This character was changed somewhere else (another tab or device). \
             Reload to get the latest version.",
        )),
        Saved::Missing => Err(AppError::NotFound),
    }
}

async fn remove(
    State(st): State<AppState>,
    Extension(me): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let id = parse_id(&id)?;
    if !st.store.delete_character(me.id, id).await? {
        return Err(AppError::NotFound);
    }
    tracing::info!(user = %me.username, character = %id, "character deleted");
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::MAX_CHARACTERS;
    use serde_json::json;

    #[test]
    fn the_limit_message_matches_the_limit() {
        assert!(TOO_MANY.contains(&MAX_CHARACTERS.to_string()));
    }

    #[test]
    fn ids_that_dont_parse_are_not_found() {
        assert!(parse_id("2f1d1a4e-8f3b-4c55-9d6e-0b7c1e2a3f40").is_ok());
        for bad in ["", "1", "../etc", "2f1d1a4e8f3b4c559d6e0b7c1e2a3f4"] {
            assert!(matches!(parse_id(bad), Err(AppError::NotFound)), "{bad}");
        }
    }

    #[test]
    fn sheets_are_objects_without_storage_keys() {
        assert_eq!(sheet(None).unwrap(), json!({}));
        let imported = json!({
            "_id": "52a1", "__v": 3, "user": {"displayName": "Someone"},
            "$resolved": true, "$promise": {}, "name": "Harsko", "notes": "kept"
        });
        assert_eq!(
            sheet(Some(imported)).unwrap(),
            json!({"name": "Harsko", "notes": "kept"})
        );
        for bad in [json!([]), json!("x"), json!(1), json!(null)] {
            assert!(matches!(sheet(Some(bad)), Err(AppError::Invalid(_))));
        }
    }
}
