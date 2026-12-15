//! `charsheet-server hash-password`: turn a password into the argon2 hash used for
//! the `CHARSHEET_BOOTSTRAP_PASSWORD_HASH` secret.
//!
//! Usage (keeps the password out of shell history and off the screen):
//!   read -rs PW && printf '%s' "$PW" | charsheet-server hash-password; unset PW

use std::io::BufRead;

use crate::auth;

pub const MIN_PASSWORD_LEN: usize = 12;

/// Read the first line of `input` and return its argon2 hash.
pub fn hash_password_cmd(mut input: impl BufRead) -> Result<String, String> {
    let mut line = String::new();
    input.read_line(&mut line).map_err(|e| e.to_string())?;
    let password = line.trim_end_matches(['\r', '\n']);
    if password.chars().count() < MIN_PASSWORD_LEN {
        return Err(format!(
            "password must be at least {MIN_PASSWORD_LEN} characters"
        ));
    }
    Ok(auth::hash_password(password))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_first_line() {
        let h = hash_password_cmd("a long enough password\nignored".as_bytes()).unwrap();
        assert!(auth::verify_password("a long enough password", &h));
    }

    #[test]
    fn strips_crlf() {
        let h = hash_password_cmd("another long password\r\n".as_bytes()).unwrap();
        assert!(auth::verify_password("another long password", &h));
    }

    #[test]
    fn length_boundary_is_exact() {
        // Characters, not bytes: 12 accented letters are 24 bytes but 12 chars.
        assert!(hash_password_cmd("ééééééééééé\n".as_bytes()).is_err()); // 11
        assert!(hash_password_cmd("éééééééééééé\n".as_bytes()).is_ok()); // 12
    }

    #[test]
    fn rejects_short() {
        assert_eq!(
            hash_password_cmd("short\n".as_bytes()),
            Err("password must be at least 12 characters".into())
        );
    }

    #[test]
    fn reports_read_errors() {
        struct Broken;
        impl std::io::Read for Broken {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(std::io::Error::other("boom"))
            }
        }
        let err = hash_password_cmd(std::io::BufReader::new(Broken)).unwrap_err();
        assert_eq!(err, "boom");
    }
}
