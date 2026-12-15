//! Password hashing and session tokens. Pure functions: no I/O, no database.

use std::sync::LazyLock;

use argon2::Argon2;
use argon2::password_hash::rand_core::{OsRng, RngCore};
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

pub const SESSION_COOKIE: &str = "charsheet_session";
pub const SESSION_DAYS: i64 = 30;

/// Hash a password as an argon2id PHC string.
pub fn hash_password(password: &str) -> String {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .expect("argon2 with default params and a fresh salt cannot fail")
        .to_string()
}

/// Check `password` against a stored PHC string. A malformed hash counts as "no match".
pub fn verify_password(password: &str, phc: &str) -> bool {
    PasswordHash::new(phc)
        .map(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
        .unwrap_or(false)
}

/// Spend the same time as a real check when the username doesn't exist, so
/// response timing doesn't reveal which usernames are valid.
pub fn burn_verify(password: &str) {
    static DUMMY: LazyLock<String> = LazyLock::new(|| hash_password("dummy-password"));
    let _ = verify_password(password, &DUMMY);
}

/// A new random session token (256 bits, URL-safe base64). Goes in the cookie only.
pub fn new_session_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/// What the database stores for a token.
pub fn token_hash(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

/// Lower-case and trim, so "Karsten " and "karsten" are the same account.
pub fn normalize_username(raw: &str) -> String {
    raw.trim().to_lowercase()
}

/// Accept only same-site relative paths as a post-login redirect target.
pub fn safe_next(next: Option<&str>) -> &str {
    match next {
        Some(n) if n.starts_with('/') && !n.starts_with("//") && !n.contains('\\') => n,
        _ => "/",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_then_verify() {
        let h = hash_password("correct horse");
        assert!(h.starts_with("$argon2id$"));
        assert!(verify_password("correct horse", &h));
        assert!(!verify_password("wrong", &h));
    }

    #[test]
    fn malformed_hash_never_matches() {
        assert!(!verify_password("anything", "not-a-phc-string"));
    }

    #[test]
    fn burn_verify_runs() {
        burn_verify("whatever");
    }

    #[test]
    fn tokens_are_random_and_long() {
        let a = new_session_token();
        let b = new_session_token();
        assert_ne!(a, b);
        assert_eq!(a.len(), 43); // 32 bytes, base64 without padding
    }

    #[test]
    fn token_hash_is_sha256() {
        assert_eq!(token_hash("x").len(), 32);
        assert_eq!(token_hash("x"), token_hash("x"));
        assert_ne!(token_hash("x"), token_hash("y"));
    }

    #[test]
    fn usernames_normalize() {
        assert_eq!(normalize_username("  Karsten "), "karsten");
    }

    #[test]
    fn next_only_allows_local_paths() {
        assert_eq!(safe_next(Some("/sheet/1")), "/sheet/1");
        assert_eq!(safe_next(Some("//evil.example")), "/");
        assert_eq!(safe_next(Some("/\\evil.example")), "/");
        assert_eq!(safe_next(Some("https://evil.example")), "/");
        assert_eq!(safe_next(None), "/");
    }
}
