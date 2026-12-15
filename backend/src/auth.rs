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

/// Usernames are 3–32 characters of `a-z 0-9 . _ -` after normalizing.
pub fn validate_username(normalized: &str) -> Result<(), &'static str> {
    let len = normalized.chars().count();
    if !(3..=32).contains(&len) {
        return Err("Usernames are 3 to 32 characters long.");
    }
    if !normalized
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
    {
        return Err("Usernames can only use letters, digits, '.', '_' and '-'.");
    }
    Ok(())
}

/// No 0/o or 1/l/i, so it's easy to read and type from a message.
const PASSWORD_SYMBOLS: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";

/// A generated password like `k7xq-m2pd-9wzr-c4tn`: 16 random symbols from 31
/// (about 79 bits), in groups of four.
pub fn generate_password() -> String {
    let n = PASSWORD_SYMBOLS.len() as u8;
    // Bytes at or above the largest multiple of n would bias the result: skip them.
    let limit = u8::MAX - (u8::MAX % n);
    let mut symbols = Vec::with_capacity(16);
    let mut byte = [0u8; 1];
    while symbols.len() < 16 {
        OsRng.fill_bytes(&mut byte);
        if byte[0] < limit {
            symbols.push(PASSWORD_SYMBOLS[usize::from(byte[0] % n)]);
        }
    }
    symbols
        .chunks(4)
        .map(|group| std::str::from_utf8(group).expect("ASCII symbols"))
        .collect::<Vec<_>>()
        .join("-")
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
    use std::time::{Duration, Instant};

    fn timed(f: impl Fn()) -> Duration {
        // Best of three, so a busy machine doesn't make it flaky.
        (0..3)
            .map(|_| {
                let start = Instant::now();
                f();
                start.elapsed()
            })
            .min()
            .unwrap()
    }

    #[test]
    fn generated_passwords_are_readable_and_random() {
        let p = generate_password();
        assert_eq!(p.len(), 19, "{p}");
        let groups: Vec<&str> = p.split('-').collect();
        assert_eq!(groups.len(), 4);
        for g in groups {
            assert_eq!(g.len(), 4);
            assert!(g.bytes().all(|c| PASSWORD_SYMBOLS.contains(&c)), "{p}");
        }
        assert!(p.chars().count() >= crate::cli::MIN_PASSWORD_LEN);
        let many: std::collections::HashSet<String> =
            (0..200).map(|_| generate_password()).collect();
        assert_eq!(many.len(), 200);
        // Every symbol turns up: none are unreachable.
        let seen: std::collections::HashSet<char> = many.iter().flat_map(|p| p.chars()).collect();
        assert_eq!(seen.len(), PASSWORD_SYMBOLS.len() + 1); // + '-'
    }

    #[test]
    fn username_rules() {
        assert_eq!(validate_username("kai"), Ok(()));
        assert_eq!(validate_username("a.b_c-9"), Ok(()));
        assert_eq!(validate_username(&"x".repeat(32)), Ok(()));
        assert!(validate_username("ab").is_err());
        assert!(validate_username(&"x".repeat(33)).is_err());
        assert!(
            validate_username("has space")
                .unwrap_err()
                .contains("letters")
        );
        assert!(validate_username("ümlaut").is_err());
        assert!(
            validate_username("UPPER").is_err(),
            "callers normalize first"
        );
    }

    #[test]
    fn unknown_users_cost_as_much_as_real_ones() {
        // If burn_verify stopped doing real work, response timing would reveal
        // which usernames exist. Generous ratio: we only catch "nearly free".
        let real = hash_password("a real password");
        burn_verify("warm up the lazy dummy hash");
        let real_check = timed(|| {
            verify_password("a guess", &real);
        });
        let dummy_check = timed(|| burn_verify("a guess"));
        assert!(
            dummy_check * 3 >= real_check,
            "dummy {dummy_check:?} vs real {real_check:?}"
        );
    }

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
