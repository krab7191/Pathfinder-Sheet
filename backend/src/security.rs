//! Security headers on every response (docs/DECISIONS.md D21, RTM SEC-9).
//!
//! The Content-Security-Policy allows scripts only from our own origin, plus
//! the exact inline bootstrap script SvelteKit writes into `index.html`,
//! identified by its SHA-256 hash and computed when the server starts.

use std::path::Path;
use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::header::{
    CACHE_CONTROL, CONTENT_SECURITY_POLICY, REFERRER_POLICY, STRICT_TRANSPORT_SECURITY,
    X_CONTENT_TYPE_OPTIONS, X_FRAME_OPTIONS,
};
use axum::http::{HeaderName, HeaderValue};
use axum::middleware::Next;
use axum::response::Response;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use sha2::{Digest, Sha256};

/// Hashes (CSP source expressions) of every inline `<script>` in `html`.
/// Scripts with a `src` attribute are loaded from our origin and need no hash.
pub fn inline_script_hashes(html: &str) -> Vec<String> {
    let mut hashes = Vec::new();
    let mut rest = html;
    while let Some(start) = rest.find("<script") {
        let after_tag = &rest[start + "<script".len()..];
        let Some(open_end) = after_tag.find('>') else {
            break;
        };
        let attributes = &after_tag[..open_end];
        let body_and_rest = &after_tag[open_end + 1..];
        let Some(close) = body_and_rest.find("</script>") else {
            break;
        };
        let body = &body_and_rest[..close];
        if !attributes.contains("src=") && !body.trim().is_empty() {
            let digest = Sha256::digest(body.as_bytes());
            hashes.push(format!("'sha256-{}'", STANDARD.encode(digest)));
        }
        rest = &body_and_rest[close + "</script>".len()..];
    }
    hashes
}

/// The policy. `https` adds `upgrade-insecure-requests` (never on plain-http dev).
pub fn content_security_policy(script_hashes: &[String], https: bool) -> String {
    let mut script_src = vec!["'self'".to_owned()];
    script_src.extend_from_slice(script_hashes);
    let mut directives = vec![
        "default-src 'self'".to_owned(),
        format!("script-src {}", script_src.join(" ")),
        // Inline *styles* stay allowed: Svelte/SvelteKit use style attributes,
        // and style injection is far less dangerous than script injection.
        "style-src 'self' 'unsafe-inline'".to_owned(),
        "img-src 'self' data:".to_owned(),
        "font-src 'self'".to_owned(),
        "connect-src 'self'".to_owned(),
        "object-src 'none'".to_owned(),
        "base-uri 'none'".to_owned(),
        "form-action 'self'".to_owned(),
        "frame-ancestors 'none'".to_owned(),
    ];
    if https {
        directives.push("upgrade-insecure-requests".to_owned());
    }
    directives.join("; ")
}

/// Precomputed header values, shared by every request.
#[derive(Clone, Debug)]
pub struct SecurityHeaders {
    csp: HeaderValue,
    https: bool,
}

impl SecurityHeaders {
    pub fn new(script_hashes: &[String], https: bool) -> Self {
        let csp = content_security_policy(script_hashes, https);
        Self {
            csp: HeaderValue::from_str(&csp).expect("CSP is plain ASCII"),
            https,
        }
    }

    /// Build from the app's `index.html`. A missing file (API-only tests,
    /// before the first web build) just means no inline scripts are allowed.
    pub fn for_static_dir(static_dir: &Path, https: bool) -> Self {
        let html = std::fs::read_to_string(static_dir.join("index.html")).unwrap_or_default();
        Self::new(&inline_script_hashes(&html), https)
    }

    pub fn csp(&self) -> &str {
        self.csp.to_str().expect("CSP is plain ASCII")
    }
}

/// Middleware: add the headers to every response, including errors and redirects.
pub async fn apply(
    State(headers): State<Arc<SecurityHeaders>>,
    req: Request,
    next: Next,
) -> Response {
    // Content-hashed build assets never change, so they can be cached for good.
    // Fonts are public and versioned by file name (cinzel-v1.woff2): a changed
    // font gets a new name. Everything else may be private and must not be stored.
    let path = req.uri().path();
    let fonts = path.starts_with("/fonts/");
    let immutable = path.starts_with("/_app/immutable/");
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    h.insert(CONTENT_SECURITY_POLICY, headers.csp.clone());
    h.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    // Not `no-referrer`: with it, browsers send `Origin: null` on form posts,
    // which our CSRF check (rightly) refuses. `same-origin` still sends
    // nothing to other sites.
    h.insert(REFERRER_POLICY, HeaderValue::from_static("same-origin"));
    h.insert(X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    h.insert(
        HeaderName::from_static("cross-origin-opener-policy"),
        HeaderValue::from_static("same-origin"),
    );
    h.insert(
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("same-origin"),
    );
    h.insert(
        HeaderName::from_static("permissions-policy"),
        HeaderValue::from_static("camera=(), microphone=(), geolocation=(), payment=(), usb=()"),
    );
    if headers.https {
        h.insert(
            STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        );
    }
    h.insert(
        CACHE_CONTROL,
        HeaderValue::from_static(if fonts {
            "public, max-age=31536000, immutable"
        } else if immutable {
            "private, max-age=31536000, immutable"
        } else {
            "no-store"
        }),
    );
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sha(s: &str) -> String {
        format!("'sha256-{}'", STANDARD.encode(Sha256::digest(s.as_bytes())))
    }

    #[test]
    fn hashes_only_inline_scripts_with_exact_bytes() {
        let html = r#"<head><script src="/a.js"></script></head>
<body><script>
  boot();
</script><script type="module">x()</script><script></script></body>"#;
        assert_eq!(
            inline_script_hashes(html),
            vec![sha("\n  boot();\n"), sha("x()")]
        );
    }

    #[test]
    fn tolerates_broken_html() {
        assert!(inline_script_hashes("<script").is_empty());
        assert!(inline_script_hashes("<script>never closed").is_empty());
        assert!(inline_script_hashes("no scripts here").is_empty());
    }

    #[test]
    fn policy_is_strict_and_lists_hashes() {
        let p = content_security_policy(&["'sha256-abc'".into()], false);
        assert!(p.contains("script-src 'self' 'sha256-abc'"));
        assert!(p.contains("default-src 'self'"));
        assert!(p.contains("frame-ancestors 'none'"));
        assert!(p.contains("object-src 'none'"));
        assert!(!p.contains("unsafe-eval"));
        assert!(!p.contains("script-src 'self' 'unsafe-inline'"));
        assert!(!p.contains("upgrade-insecure-requests"));
        assert!(content_security_policy(&[], true).ends_with("; upgrade-insecure-requests"));
    }

    #[test]
    fn reads_index_html_from_the_static_dir() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("index.html"), "<script>go()</script>").unwrap();
        let h = SecurityHeaders::for_static_dir(dir.path(), false);
        assert!(h.csp().contains(&sha("go()")));

        let missing = SecurityHeaders::for_static_dir(&dir.path().join("nope"), false);
        assert!(missing.csp().contains("script-src 'self'; "));
    }
}
