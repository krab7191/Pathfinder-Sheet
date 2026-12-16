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
| AUTH-11 | Rate-limit login attempts (per IP and per username) | D11 open item | `ratelimit.rs`, `routes.rs` `login_submit` (D22) | `ratelimit::tests::*`; `api.rs::repeated_failures_are_rate_limited_before_checking_the_password`, `::rate_limit_uses_the_peer_address_without_a_trusted_header`, `::a_successful_sign_in_resets_the_count`; e2e: "repeated wrong passwords are slowed down, politely" | ✅ `CLIENT_IP_HEADER=cf-connecting-ip` on Render (D22, measured; takes effect with the next deploy) |
| AUTH-12 | First user from deployment secrets; no public sign-up; tool to hash passwords | D3, D11 | `lib.rs` `prepare`, `store.rs` `bootstrap`, `cli.rs`, `make hash-password` | `api.rs::prepare_migrates_and_bootstraps`, `::bootstrap_skipped_when_users_exist`, `cli::*` | ✅ |
| AUTH-13 | Usernames are case- and whitespace-insensitive | D11 | `auth::normalize_username` | `auth::usernames_normalize`; e2e: "usernames are not case-sensitive" | ✅ |
| AUTH-14 | Admin page: add a user → app generates a password shown once (easy to read, e.g. `k7xq-m2pd-9wzr-c4tn`, 80 bits) → admin hands it to the tester; reset password (also ends that user's sessions); remove user. No terminal, no redeploy. | UR 2026-12-15 | `admin.rs`, `store.rs`, `auth::generate_password`, `UserAdmin.svelte`, `/admin` (D24) | `tests/admin.rs` (16 tests); `UserAdmin.svelte.spec.ts`; e2e `admin.e2e.ts`: "an admin adds a tester, who signs in with the generated password" | ✅ |
| AUTH-15 | Only admins can manage users; the bootstrap user is an admin | UR 2026-12-15 | `admin.rs` `require_admin`, `Role` enum, migration 0002 | `admin.rs::ordinary_users_cannot_tell_the_admin_api_exists`, `::the_bootstrap_user_is_an_admin`; e2e: tester can't use /admin | ✅ |
| AUTH-16 | `make add-user` fallback for when no admin can sign in | UR 2026-12-15 | n/a | n/a | ⬜ |
| AUTH-17 | Users can change their own password | UR 2026-12-15 | n/a | n/a | 💡 |
| AUTH-18 | Admin can cancel a user's access at any time, effective immediately (their next request fails): **Disable** ends all their sessions and blocks sign-in but keeps their data (re-enable later); **Remove** deletes them | UR 2026-12-15 | `store.rs` `set_enabled`, `delete_user`; sessions and sign-in check `disabled_at` | `admin.rs::disabling_cuts_access_immediately_and_can_be_undone`, `::a_session_for_a_disabled_account_is_refused_even_if_it_survived`, `::removing_a_user_deletes_the_account_and_its_sessions`; e2e: "disabling a user cuts them off on their next click" | ✅ |
| AUTH-19 | Decided (D24): passkeys (WebAuthn); no Google, no SMS/email. Self-hosted OIDC only if ever needed | UR 2026-12-15 | n/a | n/a | ⬜ next |
| AUTH-20 | Decided (D24): TOTP from any authenticator app + one-time recovery codes | UR 2026-12-15 | n/a | n/a | ⬜ next |
| AUTH-21 | Decided (D24): self-service recovery only for users with 2FA, needing a passkey or a recovery code (not the authenticator code alone); everyone else gets an admin reset | UR 2026-12-15 | n/a | n/a | ⬜ next |
| AUTH-22 | Any password change or reset ends all the user's other sessions | UR 2026-12-15 | `store.rs` `set_password` (transaction), `set_enabled` | `admin.rs::resetting_a_password_signs_them_out_everywhere` | ✅ for admin resets; self-service changes will reuse it |
| SEC-12 | **Ownership is absolute.** Every character belongs to exactly one user, set by the server from the session at creation (never from the request body). Every read, update, delete, list, export and import is scoped `WHERE owner_id = <session user>` in the query itself, not checked afterwards. Someone else's character is indistinguishable from a nonexistent one (404, same body, same timing). No endpoint lists other users or their characters. | UR 2026-12-15 ("unlike the old app"), REV §4 | `characters.rs`, `store.rs` (owner from session) | `tests/characters.rs::bad_requests_are_explained` | ✅ (D26) |
| SEC-13 | Roles are minimal: `user` (own characters only) and `admin` (manage accounts). **Admins get no access to other users' characters** either; account management never exposes sheet data | UR 2026-12-15 | `Role`; admin API returns accounts only (no sheet data, no hashes) | `admin.rs::admin_adds_a_user…` (no hash or password in list), `::admins_cannot_lock_themselves_out` | ✅ (re-check when the character API lands) |
| SEC-14 | Isolation tested exhaustively: a generated test hits *every* character route as user B against user A's character (read, write, delete, list, export, guessed and sequential ids) and expects 404 with no side effects; new routes fail CI until added to it | UR 2026-12-15 | n/a | `tests/characters.rs::nobody_else_can_reach_your_characters` (every route × other user, admin, unknown id) | ✅ (D26) |
| SEC-15 | Character ids are random (UUID v4/v7), not sequential, so they can't be enumerated (defence in depth on top of SEC-12) | REV §4 | UUID `gen_random_uuid()` | `a_new_character_starts_blank_and_named` | ✅ (D26) |
| SEC-16 | Postgres row-level security on character tables as a second wall: even a query that forgets `WHERE owner_id` returns nothing that isn't yours | mutation-testing gap review 2026-12-15 | `0003_characters.sql`, `Store::owned_by` | `row_level_security_hides_other_owners_even_without_a_where_clause` | ✅ (D26) |
| SEC-17 | Automated attack scan (OWASP ZAP baseline) against the e2e server in CI: headers, cookies, common web flaws | gap review 2026-12-15 | n/a | n/a | 💡 |

## Security and privacy (SEC)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| SEC-1 | No known-vulnerable Rust dependencies in the build; permissive licenses; crates.io only | UR "fix all CVEs", D16 | `deny.toml` | `make audit` (cargo-deny), CI `Security` | ✅ |
| SEC-2 | No known-vulnerable JavaScript dependencies | UR | `make audit` (`pnpm audit`) | `make audit` clean locally and in CI (#49444936481) | ✅ |
| SEC-3 | No secrets committed, ever | D13 | `.gitleaks.toml`, `lefthook.yml` | CI full-history gitleaks ✅ (#49444936481; one inherited finding suppressed by fingerprint, ISS-7) | ✅ |
| SEC-4 | Personal data (real characters, PDFs) never committed | D13 | `.gitignore`, `lefthook.yml` `no-private-data` | pre-commit hook | ✅ |
| SEC-5 | JavaScript license compliance check | SEC-1 parity | n/a | n/a | ⬜ |
| SEC-6 | CI supply chain: actions pinned to commit SHAs, read-only token, no persisted credentials | D19 | `.github/workflows/ci.yml` | review of workflow | ✅ |
| SEC-7 | None of upstream's exploitable flaws carried over: client-controlled DB queries, unauthenticated delete, ownership checked against request body, email/token in public responses | REV §4 | character API (not built yet) | tests to be written with the character API | ⬜ |
| SEC-8 | Errors never leak internals to clients | D11 | `error.rs` | `api.rs::healthz_reports_database_down_as_503` (generic body) | ✅ |
| SEC-9 | Security headers: CSP, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors`, HSTS in production | best practice | `security.rs` (D21) | `security::tests::*`; `api.rs::security_headers_on_every_kind_of_response`, `::no_hsts_or_upgrade_on_plain_http_dev`, `::csp_allows_exactly_the_apps_inline_bootstrap_script`; e2e: every test fails on a CSP violation, "pages are served with a strict security policy" | ✅ |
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
| DATA-2 | Character model supports homebrew: custom skills, resources, lists | forks survey §4, #131, #57 | `characters` table, `characters.rs` | `tests/characters.rs` | ✅ storage (D26); rules-aware sheet model in RULES-* |
| DATA-3 | JSON import that keeps every field | D9, #63 | n/a | n/a | ⬜ |
| DATA-4 | Users can export their own characters (backup) | D9 | n/a | n/a | ⬜ |
| DATA-5 | Production database backups with a tested restore (Neon Free keeps only 6 h of history) | D20 | nightly `pg_dump` job in GitHub Actions | n/a | ⬜ |
| MIG-1 | Harsko imported (source: statblock PDF, 2025-07-28) | UR | `fixtures/private/` (gitignored) | manual comparison with the PDF | ⬜ |
| MIG-2 | Fetch Harsko's original JSON from the old site via the user's own character list | D9 | n/a | n/a | ⛔ ISS-1 |

## Rules engine (RULES)

Source: owner's requirement 2026-12-15 (D27): tight Pathfinder 1e rules, nothing assumed, everything calculated, rules text in tooltips.

| ID | Requirement | Source | Implementation | Tests | Status |
|---|---|---|---|---|---|
| RULES-1 | The sheet stores only player choices; everything the rules determine is calculated | UR 2026-12-15, D27 | `rules/sheet.ts` (inputs only), `SheetEditor.svelte` | `sheet.spec.ts`, `SheetEditor.svelte.spec.ts`, `e2e/characters.e2e.ts` | 🚧 identity, race, ability scores; more sections follow |
| RULES-2 | Bonus stacking per the Core Rulebook (same type: highest; dodge, untyped, circumstance stack; penalties stack) | D27 | `rules/stacking.ts` | `stacking.spec.ts` (rulebook glossary cases) | ✅ |
| RULES-3 | Abilities: score, modifier, temporary changes, damage and drain | D27 | `rules/abilities.ts` (modifier table; damage, penalty, drain per CRB pg. 555) | `abilities.spec.ts` | ✅ |
| RULES-4 | Classes and levels (multiclass): BAB, base saves, hit dice and HP, skill ranks per level, class skills, favoured class bonus | D27 | `rules/classes.ts`, `rules/levels.ts`, `SheetEditor.svelte` (Classes and levels; Hit points, saves and attack) | `classes.spec.ts` (every core class against its book table), `levels.spec.ts`, `SheetEditor.svelte.spec.ts`, e2e | 🚧 11 core classes, 1–20 levels, multiclass BAB/saves/HP, 1st-level max HP, Con per level (min 1), favored class bonus, skill ranks to spend (min 1/level, human +1), alignment restrictions (cleric needs deity: D29), level-up increases unlock by level. Open: class skills are stored but used by skills (RULES-7); skill ranks use the current Int modifier for every level (the book pages read don't say whether Int changes are retroactive); human alternate favored class options; prestige and non-core classes (RULES-14) |
| RULES-5 | Core races: ability adjustments, size, speed, traits | D27 | `rules/races.ts` (checked against aonprd.com) | `abilities.spec.ts`, e2e | 🚧 ability adjustments, size, speed, languages; other racial traits next |
| RULES-6 | Derived combat stats: AC / touch / flat-footed, CMB, CMD, initiative, attacks and damage, with size, armour and Dex caps | D27 | n/a | n/a | ⬜ |
| RULES-7 | Skills: ranks, class skill bonus, ability, armour check penalty, size (Fly, Stealth), untrained use | D27 | n/a | n/a | ⬜ |
| RULES-8 | Carrying capacity and load (affects speed, Dex cap and check penalty) | D27 | n/a | n/a | ⬜ |
| RULES-9 | Spellcasting: spells per day (with bonus spells), DCs, caster level, known/prepared | D27 | n/a | n/a | ⬜ |
| RULES-10 | Every number shows its breakdown and the governing rule text (tooltip / tap), accessible by keyboard and screen reader | UR 2026-12-15, UX-6 | `Breakdown.svelte` (native popover), `rules/text.ts` (verbatim quotes with source links) | `Breakdown.svelte.spec.ts`, e2e keyboard + axe with panel open | 🚧 ability scores and modifiers; every new number uses the same component |
| RULES-11 | Feats, traits, conditions and buffs as typed effects that feed the calculations | D27 | n/a | n/a | ⬜ |
| RULES-12 | Rules data and text are Open Game Content only; OGL 1.0a and Section 15 shipped; no Product Identity | D27 | n/a | n/a | ⬜ |
| RULES-13 | Old free-text sheets and old-site imports migrate into inputs where they map; nothing is dropped | D27, DATA-3 | `readSheet` in `rules/sheet.ts` | `sheet.spec.ts` | 🚧 name, identity, race and ability scores map; everything else kept and shown under "From your old sheet" |
| RULES-14 | All official Paizo Pathfinder 1e content, Core Rulebook first, then the other official books (APG, UM, UC, ACG, ARG, …); no third-party content. Every item tagged with its source book; each character chooses which books its table allows | UR 2026-12-15 | n/a | n/a | ⬜ |
| RULES-15 | Identity fields are validated by the rules, with helper text and the source beside each: alignment is one of the nine; age is a whole number ≥ 0, checked against Tables 7-1/7-2 for the race, and aging (cumulative, never below 1) is applied to ability scores; height and weight checked against Table 7-3 for the race and the row the gender names, and can be rolled; impossible entries are refused and explained, unusual ones are flagged; unreadable old values are kept | UR 2026-12-15, D27 | `rules/vitals.ts`, `rules/identity.ts`, `SheetEditor.svelte` | `vitals.spec.ts`, `identity.spec.ts`, `abilities.spec.ts` (aging), `SheetEditor.svelte.spec.ts`, e2e | ✅ (deity list: D29) |
| RULES-16 | Verified rules extracts are cached in `docs/rules/` (source, page, date) and read before any new lookup | UR 2026-12-15 | `docs/rules/` | n/a | ✅ |

## User experience (UX) and features (FEAT)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| UX-1 | Every page passes WCAG 2.2 A/AA automated checks | D8 | n/a | e2e `expectAccessible` on login, login error, home | ✅ for current pages; ongoing |
| UX-2 | Fully usable with the keyboard | D8 | n/a | e2e: "works with the keyboard alone" | ✅ (login) |
| UX-3 | Works on mobile viewports | D8 | n/a | Playwright `mobile` project runs every e2e test | ✅ |
| UX-4 | Print view without overlays covering content | #72 | n/a | n/a | ⬜ |
| UX-5 | New name and brand, nothing of the original's branding | D7 | placeholder `charsheet` | n/a | ⬜ name TBD |
| UX-6 | **100% accessibility, no exceptions:** zero axe violations (WCAG 2.2 A/AA + best-practice rules) on every screen and every state (empty, loading, error, dialogs, admin page), on desktop and mobile; Lighthouse accessibility 100 | UR 2026-12-15 | n/a | e2e `expectAccessible` per screen; Lighthouse CI | 🚧 axe on all current screens; best-practice rules and Lighthouse to add |
| UX-7 | Lighthouse in CI on every page (login, home, admin), mobile and desktop, as a **gate**: Performance ≥ 95, Accessibility 100, Best Practices 100, SEO 100 for every audit except `is-crawlable` (the site is private and deliberately `noindex`, D2). Budgets on JS/CSS size and LCP/CLS/TBT | UR 2026-12-15 | n/a | n/a | ⬜ next after the admin page |
| UX-8 | Fast on a cold start: login page renders without JS; app shell under 50 KB gzip; immutable assets cached; text compressed (gzip/brotli) | UR 2026-12-15 | `security.rs` cache headers | n/a | 🚧 compression not yet enabled |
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
| DEV-12 | Mutation testing, local only (heavy, never in CI): `make mutants` runs cargo-mutants (Rust) and Stryker (TypeScript); survivors reviewed periodically and fixed with tests or simpler code | UR 2026-12-15 | `Makefile` `mutants*`, `.cargo/mutants.toml`, `web/stryker.config.json` (D23) | baseline 2026-12-15: web 100%; Rust 94/100 caught → 6 gaps fixed (ISS-10), re-run on those files 100% | ✅ web after admin page 92.8% (17 survivors to review); Rust re-run pending |
| DEV-13 | Property-based tests (proptest, fast-check) and a fuzz target for anything that parses outside data: JSON import, the Harsko statblock, usernames | gap review 2026-12-15 | n/a | n/a | ⬜ with JSON import |
| DEV-14 | Tests are reviewed against the RTM requirement they claim to verify, not only against the code (guards against code and tests sharing one misunderstanding) | gap review 2026-12-15 | PR template checklist | n/a | 💡 |
| DEV-15 | Major dependency upgrades, one focused PR each with the full gate and a mutation run: sqlx 0.9, argon2 0.6 + sha2 0.11, base64 0.23, TypeScript 7, pnpm 12 | UR 2026-12-15 (security) | n/a | n/a | ⬜ |

## CI/CD (CI, OPS)

| ID | Requirement | Source | Implemented in | Verified by | Status |
|---|---|---|---|---|---|
| CI-1 | Staged pipeline, cheapest first: lint + security → tests → e2e → build → `CI passed` | UR, D19 | `.github/workflows/ci.yml` | first run (#49443943918) Security ✖ correctly blocked build and `CI passed` (ISS-7); second run (#49444936481, 2026-12-15) all 7 jobs ✅ in ~4.5 min | ✅ |
| CI-2 | 100% coverage gates on both stacks | D8, D12, D17 | `Makefile` `coverage-*`, `vite.config.ts` | CI `rust-tests`, `web-tests` | ✅ locally |
| CI-3 | `master` protected: PRs only, `CI passed` required, no force-push | UR, D19 | GitHub setting | ruleset "Master" active 2026-12-15: no deletion, no force-push, PR required, `CI passed` required (Actions app, strict) | 🟡 admin bypass is "always": recommend removing |
| CI-4 | Grouped weekly dependency updates, gated by CI | D19 | `.github/dependabot.yml` | n/a | ✅ |
| OPS-1 | Deploy: Render free web service (Docker) + Neon free Postgres, no card | D20 | `render.yaml`, Neon (D25) | live smoke test 2026-12-15: https://pfchar.onrender.com runs release 7ab3c11; health, redirect, login form, CSP/HSTS/frame/cache headers, API 401 all ✔ | ✅ live (CI deploy hook + CLIENT_IP_HEADER pending) |
| OPS-5 | Production Dockerfile: small image, non-root, healthcheck | D20 | `Dockerfile`, `.dockerignore` (D25): distroless Debian 13, non-root, digest-pinned, 57 MB | CI "Container image" smoke test; `make image-smoke` | ✅ |
| OPS-2 | Deploys only from `master` after `CI passed`, behind an approval environment | UR, D19 | CI `deploy` job: `master` only, after `CI passed`, by image digest, `production` environment | first deploy | 🚧 |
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
| ISS-8 | 2026-12-15 | `Referrer-Policy: no-referrer` made Chrome send `Origin: null` on the login form post, so the CSRF check refused every sign-in | SEC-9, AUTH-10 | ✅ switched to `same-origin`; caught by e2e before shipping (D21) |
| ISS-9 | 2026-12-15 | Admin users table scrolled sideways on phones but wasn't keyboard-reachable when no row had buttons (axe `scrollable-region-focusable`); only showed up depending on data | UX-1, UX-6 | ✅ focusable labelled region; pinned by a component test |
| ISS-10 | 2026-12-15 | Mutation testing found 6 untested behaviours: timing defence (`burn_verify`), the 12-character password boundary, rate-limiter pruning edges, error-class names | DEV-12 | ✅ all killed by new tests |
| ISS-11 | 2026-12-15 | GitGuardian flagged 3: (1) upstream's hard-coded Express session secret `Sho0bd0obe3do0w4h` (`server/web.js`, upstream commit 8734293, now `legacy/`), public upstream since 2014; (2) and (3) "generic password" in `.env` and `compose.yaml`: the local Docker Postgres password `charsheet`, for a database bound to 127.0.0.1 that holds only throwaway dev data | SEC-3, SEC-10 | ✅ triaged: (2)/(3) are deliberate dev-only credentials, so mark them as test credentials in GitGuardian; (1) isn't ours, so mark it there and include it in the upstream report (SEC-10) |
| ISS-12 | 2026-12-15 | `pnpm audit`: 6 moderate advisories in `qs` and `minimatch`, pulled in by Stryker (dev-only, never shipped) | SEC-2 | ✅ forced patched versions with `overrides` in `pnpm-workspace.yaml`; remove when Stryker updates |
| ISS-13 | 2026-12-15 | `--network host` in the image smoke test hung on Docker Desktop (WSL): host networking there isn't the real host | DEV-6 | ✅ container joins the compose network and reaches the DB by service name |
| ISS-14 | 2026-12-15 | Local Postgres 17.8 was behind on security patches (17.12 out) and a major behind production | DEV-10 | ✅ Postgres 18.7, digest-pinned, new volume `db-data-18` (old one left in place) |
| ISS-15 | 2026-12-15 | PR CI failed twice after a "done": (1) a debug log line added after the last coverage run was uncovered; (2) a made-up password in a component test tripped the full-history secret scan, which `make check` didn't include and the commit hook skipped without gitleaks installed | DEV-2, SEC-3, CI-1 | ✅ root cause: claimed done without running everything CI runs. `make check` now = CI exactly (adds `make secrets`, `image-smoke`); CI calls `make secrets`; commit hook falls back to Docker gitleaks; the log line's logic is a pure, unit-tested function; finding suppressed by fingerprint, test values now obviously fake |
| ISS-16 | 2026-12-15 | First image push to GHCR: `denied` after a successful login. The push created the package (linked to the repo via the OCI source label) but was refused; re-running the job pushed fine | OPS-2 | ✅ one-off on first publish; package is public with Actions access for the repo. If it recurs: package settings → Manage Actions access → Write |
| ISS-17 | 2026-12-15 | Neon's connection string includes `channel_binding=require`, which sqlx ignores (logged as a warning), and `sslmode=require` encrypts but doesn't verify the server certificate | OPS-1, SEC | ⬜ switch Render's `DATABASE_URL` to `sslmode=verify-full` and drop `channel_binding` (sqlx verifies against the built-in Mozilla roots) |
| ISS-18 | 2026-12-15 | `.env` was committed (local-dev defaults, by my design in D14). Wrong: local copies end up holding secrets. Owner's rule: no `.env` file is ever committed | SEC-2, D14 | ✅ `.env.example` template committed; `.env`/`.env.*` gitignored; pre-commit hook refuses any env file but the templates; `make setup` and CI copy the template. History checked: the only committed version held local-only values (127.0.0.1 DB, throwaway `dev` hash), so no rotation or rewrite needed |

## Next up

Suggested order. Pick from the top, and update the rows above as you go.

Done 2026-12-15: dev environment committed, branch ruleset, first green CI, `make dev`/`make doctor` smoke tests, security headers, login rate limiting, mutation-testing baseline, admin page and roles.

1. Manual password-manager check (AUTH-2); remove the admin bypass on the ruleset (CI-3).
2. `make add-user` (AUTH-16), change own password (AUTH-17).
3. Characters: storage, API, list, and the first sheet sections (identity, race, ability scores with breakdowns, autosave with conflict handling) are done. Next: classes and levels (RULES-4), then saves, HP, AC, CMB/CMD, initiative (RULES-6), skills (RULES-7), effects editor (RULES-11), each verified against aonprd.com before coding.
4. Passkeys, TOTP 2FA + recovery codes, 2FA-gated recovery (AUTH-19…21, decided in D24). Lighthouse CI gate and compression (UX-6…8).
5. JSON import (DATA-3), then Harsko (MIG-1).
6. Dockerfile and Render + Neon deploy pipeline (OPS-5, OPS-1…3), backups (DATA-5), monitoring (OPS-4).
