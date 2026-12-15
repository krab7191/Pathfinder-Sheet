//! The server-rendered login page. Deliberately plain HTML so password managers
//! recognise it and it works without JavaScript (docs/DECISIONS.md D3).

pub const APP_NAME: &str = "charsheet";

/// Escape text for HTML element content and double-quoted attributes.
pub fn escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

pub fn login_page(next: &str, username: &str, error: Option<&str>) -> String {
    let error_html = error
        .map(|e| {
            format!(
                r#"<p class="error" role="alert" id="login-error">{}</p>"#,
                escape(e)
            )
        })
        .unwrap_or_default();
    let described_by = if error.is_some() {
        r#" aria-describedby="login-error""#
    } else {
        ""
    };
    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sign in · {app}</title>
<style>
  :root {{ color-scheme: light dark; font-family: system-ui, sans-serif; }}
  body {{ display: grid; place-items: center; min-height: 100vh; margin: 0; }}
  main {{ width: min(22rem, 90vw); }}
  label {{ display: block; margin-top: 1rem; font-weight: 600; }}
  input {{ width: 100%; box-sizing: border-box; padding: .6rem; font-size: 1rem; margin-top: .3rem; }}
  button {{ margin-top: 1.5rem; width: 100%; padding: .7rem; font-size: 1rem; cursor: pointer; }}
  .error {{ color: #c0392b; font-weight: 600; }}
</style>
</head>
<body>
<main>
<h1>{app}</h1>
{error_html}
<form method="post" action="/login">
  <input type="hidden" name="next" value="{next}">
  <label for="username">Username</label>
  <input id="username" name="username" type="text" autocomplete="username"
         autocapitalize="none" spellcheck="false" required value="{username}"{described_by}>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required{described_by}>
  <button type="submit">Sign in</button>
</form>
</main>
</body>
</html>
"#,
        app = APP_NAME,
        next = escape(next),
        username = escape(username),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_all_special_chars() {
        assert_eq!(
            escape(r#"<a href="x">&'</a>"#),
            "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;"
        );
    }

    #[test]
    fn page_has_password_manager_hints() {
        let p = login_page("/", "", None);
        assert!(p.contains(r#"autocomplete="username""#));
        assert!(p.contains(r#"autocomplete="current-password""#));
        assert!(p.contains(r#"method="post""#));
        assert!(!p.contains("role=\"alert\""));
    }

    #[test]
    fn page_escapes_user_input_and_shows_error() {
        let p = login_page("/x\"><script>", "<b>", Some("Nope"));
        assert!(p.contains(r#"value="/x&quot;&gt;&lt;script&gt;""#));
        assert!(p.contains(r#"value="&lt;b&gt;""#));
        assert!(p.contains(r#"role="alert" id="login-error">Nope<"#));
        assert!(p.contains(r#"aria-describedby="login-error""#));
    }
}
