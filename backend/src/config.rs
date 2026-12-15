use std::path::PathBuf;

/// Runtime configuration. Built from environment variables by [`Config::from_lookup`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config {
    pub database_url: String,
    /// Directory with the built Svelte app (served behind login).
    pub static_dir: PathBuf,
    /// Set the `Secure` cookie flag. Only disable for plain-http local development.
    pub cookie_secure: bool,
    pub bootstrap: Option<BootstrapUser>,
    /// Header holding the real client IP, set by the hosting proxy (for login
    /// rate limiting). Unset: use the TCP peer address. Never trust a header
    /// the proxy doesn't overwrite. See docs/DECISIONS.md D22.
    pub client_ip_header: Option<String>,
    /// Which build this is (the git commit), shown at `/version`. "dev" locally.
    pub release: String,
}

/// The first user, created from deployment secrets when the users table is empty.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BootstrapUser {
    pub username: String,
    /// An argon2 PHC string, from `charsheet-server hash-password`.
    pub password_hash: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ConfigError {
    Missing(&'static str),
    Invalid(&'static str, String),
}

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Missing(k) => write!(f, "missing required setting {k}"),
            Self::Invalid(k, v) => write!(f, "invalid value for {k}: {v:?}"),
        }
    }
}

impl std::error::Error for ConfigError {}

impl Config {
    /// Read configuration through `get`, normally `|k| std::env::var(k).ok()`.
    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let database_url = get("DATABASE_URL").ok_or(ConfigError::Missing("DATABASE_URL"))?;
        let static_dir = PathBuf::from(get("STATIC_DIR").unwrap_or_else(|| "web/build".into()));
        let cookie_secure = match get("COOKIE_SECURE").as_deref() {
            None | Some("true") | Some("1") => true,
            Some("false") | Some("0") => false,
            Some(other) => return Err(ConfigError::Invalid("COOKIE_SECURE", other.into())),
        };
        let bootstrap = match (
            get("CHARSHEET_BOOTSTRAP_USERNAME"),
            get("CHARSHEET_BOOTSTRAP_PASSWORD_HASH"),
        ) {
            (Some(username), Some(password_hash)) => Some(BootstrapUser {
                username,
                password_hash,
            }),
            (None, None) => None,
            (Some(_), None) => {
                return Err(ConfigError::Missing("CHARSHEET_BOOTSTRAP_PASSWORD_HASH"));
            }
            (None, Some(_)) => return Err(ConfigError::Missing("CHARSHEET_BOOTSTRAP_USERNAME")),
        };
        let client_ip_header = get("CLIENT_IP_HEADER")
            .map(|h| h.trim().to_ascii_lowercase())
            .filter(|h| !h.is_empty());
        let release = get("CHARSHEET_RELEASE")
            .filter(|r| !r.trim().is_empty())
            .unwrap_or_else(|| "dev".into());
        Ok(Self {
            database_url,
            static_dir,
            cookie_secure,
            bootstrap,
            client_ip_header,
            release,
        })
    }

    /// Where to listen: `BIND` if set, else all interfaces on `PORT` (what
    /// hosts like Render set), else localhost:8000 for development.
    pub fn bind_address(get: impl Fn(&str) -> Option<String>) -> String {
        match (get("BIND"), get("PORT")) {
            (Some(bind), _) => bind,
            (None, Some(port)) => format!("0.0.0.0:{port}"),
            (None, None) => "127.0.0.1:8000".into(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn cfg(pairs: &[(&str, &str)]) -> Result<Config, ConfigError> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        Config::from_lookup(|k| map.get(k).cloned())
    }

    #[test]
    fn defaults() {
        let c = cfg(&[("DATABASE_URL", "postgres://x")]).unwrap();
        assert_eq!(c.database_url, "postgres://x");
        assert_eq!(c.static_dir, PathBuf::from("web/build"));
        assert!(c.cookie_secure);
        assert_eq!(c.bootstrap, None);
        assert_eq!(c.client_ip_header, None);
        assert_eq!(c.release, "dev");
    }

    #[test]
    fn release_comes_from_the_build() {
        let c = cfg(&[("DATABASE_URL", "d"), ("CHARSHEET_RELEASE", "9c3d583")]).unwrap();
        assert_eq!(c.release, "9c3d583");
        let blank = cfg(&[("DATABASE_URL", "d"), ("CHARSHEET_RELEASE", " ")]).unwrap();
        assert_eq!(blank.release, "dev");
    }

    #[test]
    fn bind_address_prefers_bind_then_port() {
        let lookup = |pairs: &'static [(&'static str, &'static str)]| {
            move |k: &str| {
                pairs
                    .iter()
                    .find(|(key, _)| *key == k)
                    .map(|(_, v)| v.to_string())
            }
        };
        assert_eq!(Config::bind_address(lookup(&[])), "127.0.0.1:8000");
        assert_eq!(
            Config::bind_address(lookup(&[("PORT", "10000")])),
            "0.0.0.0:10000"
        );
        assert_eq!(
            Config::bind_address(lookup(&[("PORT", "10000"), ("BIND", "127.0.0.1:9")])),
            "127.0.0.1:9"
        );
    }

    #[test]
    fn client_ip_header_is_normalized() {
        let c = cfg(&[
            ("DATABASE_URL", "d"),
            ("CLIENT_IP_HEADER", " X-Forwarded-For "),
        ])
        .unwrap();
        assert_eq!(c.client_ip_header.as_deref(), Some("x-forwarded-for"));
        let blank = cfg(&[("DATABASE_URL", "d"), ("CLIENT_IP_HEADER", "")]).unwrap();
        assert_eq!(blank.client_ip_header, None);
    }

    #[test]
    fn database_url_required() {
        assert_eq!(cfg(&[]), Err(ConfigError::Missing("DATABASE_URL")));
    }

    #[test]
    fn cookie_secure_values() {
        for (v, want) in [("true", true), ("1", true), ("false", false), ("0", false)] {
            let c = cfg(&[("DATABASE_URL", "d"), ("COOKIE_SECURE", v)]).unwrap();
            assert_eq!(c.cookie_secure, want, "{v}");
        }
        let err = cfg(&[("DATABASE_URL", "d"), ("COOKIE_SECURE", "yes")]).unwrap_err();
        assert_eq!(err.to_string(), "invalid value for COOKIE_SECURE: \"yes\"");
    }

    #[test]
    fn static_dir_override() {
        let c = cfg(&[("DATABASE_URL", "d"), ("STATIC_DIR", "/srv/app")]).unwrap();
        assert_eq!(c.static_dir, PathBuf::from("/srv/app"));
    }

    #[test]
    fn bootstrap_needs_both_halves() {
        let c = cfg(&[
            ("DATABASE_URL", "d"),
            ("CHARSHEET_BOOTSTRAP_USERNAME", "me"),
            ("CHARSHEET_BOOTSTRAP_PASSWORD_HASH", "$argon2id$x"),
        ])
        .unwrap();
        assert_eq!(
            c.bootstrap,
            Some(BootstrapUser {
                username: "me".into(),
                password_hash: "$argon2id$x".into()
            })
        );

        let only_user = cfg(&[
            ("DATABASE_URL", "d"),
            ("CHARSHEET_BOOTSTRAP_USERNAME", "me"),
        ]);
        assert_eq!(
            only_user.unwrap_err().to_string(),
            "missing required setting CHARSHEET_BOOTSTRAP_PASSWORD_HASH"
        );
        let only_hash = cfg(&[
            ("DATABASE_URL", "d"),
            ("CHARSHEET_BOOTSTRAP_PASSWORD_HASH", "h"),
        ]);
        assert_eq!(
            only_hash,
            Err(ConfigError::Missing("CHARSHEET_BOOTSTRAP_USERNAME"))
        );
    }
}
