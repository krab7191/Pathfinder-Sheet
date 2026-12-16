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
  /* Same look as the app (web/src/app.css). */
  @font-face {{ font-family: 'Cinzel'; src: url('/fonts/cinzel-v1.woff2') format('woff2'); font-weight: 400 900; font-display: swap; }}
  :root {{ color-scheme: light dark; --bg: #efe3c8; --edge: #ddc9a0; --panel: #f7efdc; --field: #fffaf0;
    --ink: #2a1d12; --soft: #5a4632; --accent: #7b1e1e; --accent-ink: #fbf3e2; --rule: #9c7a3c; --rule-soft: #cdb27a; }}
  @media (prefers-color-scheme: dark) {{ :root {{ --bg: #17120d; --edge: #0d0a07; --panel: #221a13; --field: #120e0a;
    --ink: #eddcbc; --soft: #c8b38d; --accent: #e3a857; --accent-ink: #1a120a; --rule: #a8843f; --rule-soft: #5c4a2a; }} }}
  * {{ box-sizing: border-box; }}
  body {{ display: grid; place-items: center; min-height: 100vh; margin: 0; color: var(--ink);
    font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif; font-size: 1.0625rem;
    background: radial-gradient(ellipse at 50% 30%, var(--bg) 55%, var(--edge) 100%) fixed; }}
  main {{ width: min(24rem, 92vw); padding: 1.75rem 1.75rem 2rem; background: var(--panel);
    border: 1px solid var(--rule); border-radius: .4rem;
    box-shadow: 0 6px 24px rgb(0 0 0 / .25), inset 0 0 0 3px var(--panel), inset 0 0 0 4px var(--rule-soft); }}
  h1 {{ font-family: 'Cinzel', Georgia, serif; font-size: 2rem; letter-spacing: .06em; text-align: center;
    margin: 0 0 1rem; padding-bottom: .5rem; border-bottom: 3px double var(--rule); }}
  label {{ display: block; margin-top: 1rem; font-weight: 600; color: var(--soft); font-size: .95rem; }}
  input {{ width: 100%; padding: .6rem; font: inherit; margin-top: .3rem; color: var(--ink); background: var(--field);
    border: 1px solid var(--rule); border-radius: .25rem; }}
  input:focus-visible {{ outline: 2px solid var(--accent); border-color: var(--accent); }}
  button {{ margin-top: 1.5rem; width: 100%; padding: .75rem; font-family: 'Cinzel', Georgia, serif; font-weight: 700;
    font-size: 1rem; letter-spacing: .08em; cursor: pointer; color: var(--accent-ink); background: var(--accent);
    border: 1px solid var(--accent); border-radius: .25rem; }}
  button:focus-visible {{ outline: 3px solid var(--accent); outline-offset: 2px; }}
  .error {{ color: var(--accent); font-weight: 700; }}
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
