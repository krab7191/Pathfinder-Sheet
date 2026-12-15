# Requirements Traceability Matrix (RTM)

The single place to answer **"what must this app do, is it done, and how do we
know?"** Every requirement traces back to where it came from and forward to the
code and tests that satisfy it.

Related: [DECISIONS.md](DECISIONS.md) (why), [upstream-review.md](upstream-review.md),
[forks-survey.md](forks-survey.md) (where many requirements came from).

## How to use this file

- **Every PR** that adds, changes or completes a requirement updates its row here,
  in the same PR. Reviewers check this.
- **New requirement or bug:** add a row with the next free ID in its area (IDs are
  never reused or renumbered). Bugs and incidents also get an entry in the
  [issue log](#issue-log).
- **Status is earned by evidence:** a row is only ✅ when the *Verified by*
  column names automated tests (or a dated manual check) that prove it.
- Test references: `api.rs::name` = `backend/tests/api.rs`, `auth::name` etc. =
  unit tests in `backend/src/<module>.rs`, `api.spec` / `Account.spec` = `web/src/lib/…`,
  `e2e: "name"` = `web/e2e/auth.e2e.ts`.

**Status:** ✅ done · 🔍 built, needs verification · 🟡 partial / in progress ·
⬜ open · ⛔ blocked · 💡 idea, not committed to

**Sources:** `Dn` = decision · `#n` = upstream issue on Mottokrosh/Sheet ·
`UR` = user request · `REV §n` = upstream review section

---

## Authentication and access (AUTH)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| AUTH-1 | Everything (pages, static assets, API) requires sign-in | D2 | `routes.rs` `require_session` | `api.rs::pages_redirect_to_login_keeping_the_destination`, `::static_files_are_private_too`, `::api_returns_401_json`; e2e: "visitors are sent to the login page…" | ✅ |
| AUTH-2 | Login form works with password managers and without JavaScript | D3, UR | `html.rs` `login_page` | `html::page_has_password_manager_hints`; e2e: "the login form is one password managers recognise" | 🔍 automated ✅; manual check with 1Password/Bitwarden pending |
| AUTH-3 | Passwords stored only as argon2id hashes | D3 | `auth.rs` | `auth::hash_then_verify`, `::malformed_hash_never_matches` | ✅ |
| AUTH-4 | Session cookie: random 256-bit, `HttpOnly; Secure; SameSite=Lax`; DB stores only its SHA-256 | D3 | `auth.rs`, `routes.rs` `session_cookie`, `store.rs` | `api.rs::login_sets_a_hardened_cookie_and_redirects`, `auth::tokens_are_random_and_long`, `::token_hash_is_sha256` | ✅ |
| AUTH-5 | Active users are never logged out: sliding 30-day sessions | D11, #70, REV §2.1 | `store.rs` `touch_session`, `routes.rs` | `api.rs::sessions_slide_forward`, `::session_unlocks_api_and_app`; e2e: "sessions survive a reload" | ✅ |
| AUTH-6 | Expired and forged sessions rejected; expired rows cleaned up | D11 | `store.rs` | `api.rs::expired_sessions_are_rejected_and_cleaned_up`, `::bogus_cookie_is_rejected` | ✅ |
| AUTH-7 | Sign-out ends the session on the server | D3 | `routes.rs` `logout` | `api.rs::logout_kills_the_session`; e2e: "signing out ends the session" | ✅ |
| AUTH-8 | Login doesn't reveal which usernames exist (same message; dummy hash for timing) | D11 | `routes.rs` `login_submit`, `auth::burn_verify` | `api.rs::unknown_user_gets_the_same_error` (timing not measured) | ✅ |
| AUTH-9 | No open redirect via `next` | D11 | `auth::safe_next` | `auth::next_only_allows_local_paths`, `api.rs::login_ignores_offsite_next`, `::login_page_drops_offsite_next` | ✅ |
| AUTH-10 | Cross-site state-changing requests refused (CSRF) | D11 | `routes.rs` `same_origin` | `api.rs::cross_site_posts_are_refused`, `::origin_without_host_is_refused`; e2e: "refuses cross-site form posts" | ✅ |
| AUTH-11 | Rate-limit login attempts (per IP and per username) | D11 open item | n/a | n/a | ⬜ **required before any public exposure** |
| AUTH-12 | First user from deployment secrets; no public sign-up; tool to hash passwords | D3, D11 | `lib.rs` `prepare`, `store.rs` `bootstrap`, `cli.rs`, `make hash-password` | `api.rs::prepare_migrates_and_bootstraps`, `::bootstrap_skipped_when_users_exist`, `cli::*` | ✅ |
| AUTH-13 | Usernames are case- and whitespace-insensitive | D11 | `auth::normalize_username` | `auth::usernames_normalize`; e2e: "usernames are not case-sensitive" | ✅ |
| AUTH-14 | Add/remove users and change passwords without a redeploy | forks survey | n/a | n/a | ⬜ |

## Security and privacy (SEC)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| SEC-1 | No known-vulnerable Rust dependencies in the build; permissive licenses; crates.io only | UR "fix all CVEs", D16 | `deny.toml` | `make audit` (cargo-deny), CI `Security` | ✅ |
| SEC-2 | No known-vulnerable JavaScript dependencies | UR | `make audit` (`pnpm audit`) | `make audit` clean 2026-12-14; CI `Security` | ✅ locally; CI run pending |
| SEC-3 | No secrets committed, ever | D13 | `.gitleaks.toml`, `lefthook.yml` | CI `Security` (full-history gitleaks), pre-commit hook | 🔍 first CI run pending |
| SEC-4 | Personal data (real characters, PDFs) never committed | D13 | `.gitignore`, `lefthook.yml` `no-private-data` | pre-commit hook | ✅ |
| SEC-5 | JavaScript license compliance check | SEC-1 parity | n/a | n/a | ⬜ |
| SEC-6 | CI supply chain: actions pinned to commit SHAs, read-only token, no persisted credentials | D19 | `.github/workflows/ci.yml` | review of workflow | ✅ |
| SEC-7 | None of upstream's exploitable flaws carried over: client-controlled DB queries, unauthenticated delete, ownership checked against request body, email/token in public responses | REV §4 | character API (not built yet) | tests to be written with the character API | ⬜ |
| SEC-8 | Errors never leak internals to clients | D11 | `error.rs` | `api.rs::healthz_reports_database_down_as_503` (generic body) | ✅ |
| SEC-9 | Security headers: CSP, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors`, HSTS in production | best practice | n/a | n/a | ⬜ |
| SEC-10 | Upstream maintainer told privately about the live site's vulnerabilities (and the 2013 API key in history, ISS-7) | REV, D1 | user action | n/a | ⬜ |
| SEC-11 | Upstream data reachable via an old statblock link never exposed by us | D2 | private by design | AUTH-1 tests | ✅ |

## Reliability (REL)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| REL-1 | Database down → fast, clear 503 ("not saved, retry"); never a hung request | REV §1, §5, #134 | `store.rs` `connect` (5 s acquire timeout), `error.rs` | `api.rs::*_reports_database_down*`, `::connect_works_and_fails_fast` | ✅ |
| REL-2 | Client shows server errors with Retry; only a 401 means "signed out" | REV §2.3, #122 | `api.ts`, `Account.svelte` | `api.spec` (all), `Account.spec` "shows server errors and recovers on retry" | ✅ |
| REL-3 | Graceful shutdown on SIGTERM / Ctrl-C | D18 | `main.rs` `shutdown_signal` | exercised by Playwright teardown (SIGTERM) on every e2e run | ✅ |
| REL-4 | Health endpoint for the platform | D18 | `routes.rs` `healthz` | `api.rs::healthz_ok`; e2e: "health check is public" | ✅ |
| REL-5 | Autosave failures are visible, retried, and unsaved changes survive (warn on leave) | REV §3 | n/a | n/a | ⬜ with sheet editing |
| REL-6 | Two tabs editing the same character don't silently overwrite each other | REV §3 | n/a | n/a | ⬜ |
| REL-7 | Deleting needs a confirmation that actually works, and is recoverable | #121, #122 | n/a | n/a | ⬜ |

## Data and migration (DATA, MIG)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| DATA-1 | Postgres via sqlx; migrations run automatically at startup | D5, D10 | `store.rs`, `backend/migrations/` | `api.rs::prepare_*` | ✅ |
| DATA-2 | Character model supports homebrew: custom skills, resources, lists | forks survey §4, #131, #57 | n/a | n/a | ⬜ |
| DATA-3 | JSON import that keeps every field | D9, #63 | n/a | n/a | ⬜ |
| DATA-4 | Users can export their own characters (backup) | D9 | n/a | n/a | ⬜ |
| DATA-5 | Production database backups with a tested restore (Neon Free keeps only 6 h of history) | D20 | nightly `pg_dump` job in GitHub Actions | n/a | ⬜ |
| MIG-1 | Harsko imported (source: statblock PDF, 2025-07-28) | UR | `fixtures/private/` (gitignored) | manual comparison with the PDF | ⬜ |
| MIG-2 | Fetch Harsko's original JSON from the old site via the user's own character list | D9 | n/a | n/a | ⛔ ISS-1 |

## User experience (UX) and features (FEAT)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| UX-1 | Every page passes WCAG 2.2 A/AA automated checks | D8 | n/a | e2e `expectAccessible` on login, login error, home | ✅ for current pages; ongoing |
| UX-2 | Fully usable with the keyboard | D8 | n/a | e2e: "works with the keyboard alone" | ✅ (login) |
| UX-3 | Works on mobile viewports | D8 | n/a | Playwright `mobile` project runs every e2e test | ✅ |
| UX-4 | Print view without overlays covering content | #72 | n/a | n/a | ⬜ |
| UX-5 | New name and brand, nothing of the original's branding | D7 | placeholder `charsheet` | n/a | ⬜ name TBD |
| FEAT-1 | Character sheet parity with the legacy app (abilities, skills, combat, AC, saves, spells, feats, traits, gear, money, notes) | D4 | n/a | n/a | ⬜ |
| FEAT-2 | Statblock view | legacy | n/a | n/a | ⬜ |
| FEAT-3 | Sharing a read-only statblock (conflicts with D2 "private"; needs a decision) | legacy | n/a | n/a | 💡 |
| FEAT-4 | Homebrew features: power/mana points, add/remove skills and ability scores, conditions tracker, senses and movement lists, templates, bloodlines | #131, #104 | n/a | n/a | ⬜ |
| FEAT-5 | Offline use (PWA) | forks survey | n/a | n/a | 💡 |

## Developer experience (DEV)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| DEV-1 | One idempotent command sets up everything: `make setup` | UR | `scripts/setup.sh` | each step run individually on 2026-12-14; full run pending `.env` (ISS-2) | 🔍 |
| DEV-2 | `make doctor` diagnoses problems with fix hints | UR | `scripts/doctor.sh` | manual run 2026-12-14 (correctly flagged missing tool, `.env`, hooks; port ownership) | ✅ |
| DEV-3 | `make dev`: API auto-restart + web hot reload, one Ctrl-C stops both | UR | `Makefile`, `concurrently`, `watchexec` | smoke test 2026-12-14: up in 11 s, sign-in through the Vite proxy, one Ctrl-C → clean shutdown, ports freed, 0 processes left | ✅ |
| DEV-4 | `.env` (committed defaults) / `.env.local` (personal) with documented precedence | UR, D14 | `scripts/with-env.sh`, `main.rs` `load_env_files`, `.env.local.example` | manual; `.env` blocked by ISS-2 | 🟡 |
| DEV-5 | Tests never touch dev data; test DB in RAM; e2e uses its own DB and port; nothing left running | UR | `compose.yaml`, `scripts/e2e.sh`, `playwright.config.ts` | verified 2026-12-14: no leftover processes or ports after `make e2e` | ✅ |
| DEV-6 | Works on Linux, macOS and WSL2 (LF endings, GNU Make 3.81, bash 3.2) | UR | `.gitattributes`, `Makefile`, scripts | Linux/WSL2 ✅; **macOS not yet tested** | 🟡 |
| DEV-7 | Zero-setup devcontainer / Codespaces | UR | n/a | n/a | ⬜ |
| DEV-8 | Git hooks within budget: pre-commit ≤5 s (staged files), pre-push ≤60 s (no Docker) | UR | `lefthook.yml` | `lefthook validate` ✅; timing to confirm once installed | 🔍 |
| DEV-9 | Docs let a newcomer contribute without asking anything | UR | `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, PR template | a newcomer actually tries it | 🔍 |
| DEV-10 | Toolchains pinned: Rust, Node, pnpm, cargo tools, Postgres image | UR | `rust-toolchain.toml`, `.node-version`, `packageManager`, `setup.sh`, `compose.yaml` | n/a | ✅ |
| DEV-11 | Cleanup commands only touch this project; destructive ones ask first | UR | `Makefile` `down`, `db-reset`, `distclean` | manual | 🔍 |

## CI/CD (CI, OPS)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| CI-1 | Staged pipeline, cheapest first: lint + security → tests → e2e → build → `CI passed` | UR, D19 | `.github/workflows/ci.yml` | first run 2026-12-15 (#49443943918): lint, Rust and web coverage, e2e all ✅ on GitHub; Security ✖ (ISS-7) correctly blocked the build and `CI passed` | 🔍 green run pending ISS-7 fix push |
| CI-2 | 100% coverage gates on both stacks | D8, D12, D17 | `Makefile` `coverage-*`, `vite.config.ts` | CI `rust-tests`, `web-tests` | ✅ locally |
| CI-3 | `master` protected: PRs only, `CI passed` required, no force-push | UR, D19 | GitHub setting | n/a | ⬜ user to enable |
| CI-4 | Grouped weekly dependency updates, gated by CI | D19 | `.github/dependabot.yml` | n/a | ✅ |
| OPS-1 | Deploy: Render free web service (Docker) + Neon free Postgres, no card | D20 | n/a | n/a | ⬜ |
| OPS-5 | Production Dockerfile: small image, non-root, healthcheck | D20 | n/a | n/a | ⬜ |
| OPS-2 | Deploys only from `master` after `CI passed`, behind an approval environment | UR, D19 | n/a | n/a | ⬜ |
| OPS-3 | Production config only from platform secrets; `.env` files never read in production | D14 | `main.rs` loads dotenv only when the files exist; image won't contain them | n/a | 🟡 verify in Dockerfile (OPS-5) |
| OPS-4 | Uptime monitoring with alerts (the old site died silently) | ISS-1 | n/a | n/a | ⬜ |

---

## Issue log

Bugs, incidents and blockers. Newest at the bottom. Link a requirement when one exists.

| ID | Date | Issue | Affects | Status / resolution |
|---|---|---|---|---|
| ISS-1 | 2026-12-14 | Legacy site's database is down: every DB-backed request hangs 30 s then returns 503 (Heroku H12). Same as upstream #134. | MIG-2 | ⛔ external; retry later |
| ISS-2 | 2026-12-14 | Claude can't write `.env` (local safety hook). Contents staged for the user to copy. | DEV-1, DEV-4 | ⬜ user copies the file |
| ISS-3 | 2026-12-14 | `cargo audit` reports `rsa` and `libsqlite3-sys` advisories from sqlx drivers that are never compiled | SEC-1 | ✅ gate on `cargo deny` (D16) |
| ISS-4 | 2026-12-14 | Broken submodule entry `Hacktoberfest2019-1` (no `.gitmodules`) inherited from upstream | n/a | ✅ removed; next commit drops it |
| ISS-5 | 2026-12-14 | Rust 1.87 too old for current crates (`time` advisory fix, `cargo-audit`) | SEC-1 | ✅ updated to 1.100.1, pinned |
| ISS-6 | 2026-12-14 | Shuttle is shutting down (docs: "ceasing operations"; no sign-up; pricing page 404) | OPS-1 | ✅ hosting moved to Render + Neon (D20) |
| ISS-7 | 2026-12-15 | First CI run: gitleaks found an `API_KEY` (mLab-era) in a 2013 upstream commit (`app/scripts/app.js`), at the pre-`legacy/` path the path allowlist didn't cover | SEC-3 | ✅ suppressed by exact fingerprint in `.gitleaksignore` (any new finding still fails); include in the upstream report (SEC-10) |

## Next up

Suggested order. Pick from the top, and update the rows above as you go.

1. Copy `.env` (ISS-2), run `make setup`, and commit the dev environment.
2. Enable branch protection (CI-3); confirm the first CI run (CI-1, SEC-2, SEC-3).
3. Smoke-test `make dev` and `make doctor` (DEV-2, DEV-3); manual password-manager check (AUTH-2).
4. Security headers (SEC-9) and login rate limiting (AUTH-11).
5. Character data model (DATA-2) and API, with upstream's flaws designed out (SEC-7).
6. JSON import (DATA-3), then Harsko (MIG-1).
7. Dockerfile and Render + Neon deploy pipeline (OPS-5, OPS-1…3), backups (DATA-5), monitoring (OPS-4).
