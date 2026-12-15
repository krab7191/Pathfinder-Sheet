# Decisions log

Every decision that shapes this fork goes here, newest at the bottom, with the
reason. If something changes, add a new entry that supersedes the old one.
Don't edit history.

Background: [`upstream-review.md`](upstream-review.md) is the review of the
original app (Mottokrosh/Sheet) that started this fork, and
[`forks-survey.md`](forks-survey.md) covers its forks, branches and open issues
(feature backlog ideas).

---

## D1 — Fork and self-host instead of contributing upstream (2026-12-14)
Upstream has 18 open PRs, mostly dependabot bumps up to ~5 years old, and the
author rarely responds. The live site has data-exposure and auth bugs (see the
review). We fork, fix and host our own copy. The license is MIT, so we keep
`LICENSE` and credit the original author in the README.

## D2 — Private for now (2026-12-14)
The app is not public. Everything, including the static app and the API, sits
behind a login.

## D3 — Login via a real HTML form that works with password managers (2026-12-14)
- A server-rendered `<form method="post">` with `autocomplete="username"` and
  `autocomplete="current-password"` fields. It works without JavaScript, and
  1Password, Bitwarden and browser managers detect it, autofill it and offer to
  save it.
- Not HTTP Basic Auth or a JS prompt (managers handle those poorly), and not a
  bare shared password with no username.
- Passwords are hashed with argon2id. Sessions use a random 256-bit token in an
  `HttpOnly; Secure; SameSite=Lax` cookie. Only the token's SHA-256 is stored in
  the database, so a DB leak doesn't leak live sessions.
- The first user comes from deployment secrets (bootstrap). There is no public sign-up.

## D4 — Rewrite: Svelte frontend and Rust backend (2026-12-14)
The old stack (Node 8 engine, Express 3, Angular 1.2, bower, Grunt 0.4 +
Compass) is end-of-life and is where nearly all the CVEs come from. Rewriting
removes that dependency tree instead of patching it.
- Backend: Rust with axum and sqlx.
- Frontend: SvelteKit with a static adapter (SPA). The Rust server serves the
  built files itself, so there is one origin, one deploy and no CORS.
- The old Angular/Node code stays in the repo as a reference until the new app
  matches it, then gets deleted.

## D5 — Database: Postgres (2026-12-14)
- Considered SQLite first. Shuttle's disk isn't guaranteed to survive redeploys,
  so an embedded SQLite file could be wiped. We rejected Litestream (restore on
  every cold start, risk of losing the last writes) and Turso (`sqlx` can't talk
  to it, and its library is less mature).
- Postgres through sqlx. Production uses Shuttle's managed Postgres, or Neon's
  free tier if Shuttle's free plan is too limited.
- Tests run against real Postgres in Docker (`compose.yaml`), not SQLite, so
  they behave like production.
- Database access sits behind a small interface, so switching later is cheap.

## D6 — Hosting: Shuttle.rs (2026-12-14)
Rust-native deploys with no server to run. The Oracle Always Free VM is ruled
out because free capacity is never available in practice. Shuttle has changed
its plans before, so check the current free tier before relying on it. The
Shuttle glue stays a thin layer over a plain `build_router()`, so moving to
Fly, Render or similar would be a small change.

## D7 — Name/brand: TBD (2026-12-14)
Rebrand away from the original (no "Mottokrosh's…" titles, no house ads). Until
we pick a name, the placeholder is **`charsheet`** (crate, package and page
titles). Renaming is one search-and-replace.

## D8 — Quality bar (2026-12-14)
- 100% unit-test coverage. CI fails below it: `cargo llvm-cov` for Rust,
  Vitest coverage thresholds for Svelte.
- End-to-end tests with Playwright, plus accessibility/usability checks
  (axe-core).
- CI also fails on any known advisory: `cargo audit` and `pnpm audit`.

## D9 — Data migration (2026-12-14)
Characters from the old site, starting with **Harsko**, are exported one at a
time by id from the old site's public single-character route
(`/api/v1/characters/<id>`), using ids from the user's own logged-in character
list. We do not scan the old site's open list endpoint. The new app needs a
JSON import that keeps every field.

## D10 — sqlx 0.8, decoupled from Shuttle (2026-12-14)
sqlx 0.9 needs Rust ≥1.94 (local toolchain is 1.87), and `shuttle-shared-db`
0.57 is built on sqlx 0.8. We use **sqlx 0.8**. The Shuttle layer asks for a
connection *string* rather than Shuttle's `PgPool`, and we build our own pool,
so our sqlx version never has to match Shuttle's.

## D11 — Backend layout and auth details (2026-12-14)
- A Cargo workspace at the repo root with one crate, `backend/` (`charsheet-server`).
  `lib.rs` exposes `build_router(AppState)`. `main.rs` is a thin launcher and is the
  only file excluded from coverage.
- Sessions are server-side in Postgres with a **sliding 30-day expiry**. Every
  authenticated request pushes expiry out and refreshes the cookie, so active
  users never get logged out (fixes the old hourly Google-token logout).
- Unauthenticated: `/api/*` → `401` JSON; anything else → `303` to `/login?next=…`.
  `next` only accepts same-site relative paths (no open redirect).
- Non-GET requests with an `Origin` header that doesn't match `Host` are
  rejected (CSRF defence on top of `SameSite=Lax`).
- When the username doesn't exist, the password is still checked against a dummy
  argon2 hash, so response timing doesn't reveal which usernames exist.
- Usernames are trimmed and lower-cased.
- To create a password hash for the bootstrap secret, run
  `charsheet-server hash-password` (reads the password from stdin).
- Using argon2 0.5 (stable API) for now. 0.6 is out; upgrading is a follow-up.

## D12 — What "100% coverage" means for the backend (2026-12-14)
The gate (`make coverage-rust`) requires **100% of lines and 100% of
functions**, measured with `cargo llvm-cov` over unit tests and HTTP-level
integration tests against real Postgres. `src/main.rs` (the ~25-line launcher)
is the only exclusion. Region coverage is reported but not gated. It sits around
97%, and what's left is `?` error arms that can't realistically be triggered
(for example, the database failing halfway through a migration that already
succeeded). Gating on regions would mean writing fake failure seams into
production code just to satisfy the tool.

## D13 — Personal data stays out of the repo (2026-12-14)
The fork is likely public on GitHub. Real character data, such as Harsko's
exported JSON or the old PDF sheet, lives in `fixtures/private/`, which is
gitignored. Committed test fixtures are made-up characters.

## D14 — Configuration: `.env`, `.env.local`, production secrets (2026-12-14)
- `.env` is **committed** and holds safe local-development defaults only: ports,
  local DB URLs, log levels, and a throwaway `dev` login (`dev` / `charsheet-dev`).
  It must never hold a real secret.
- `.env.local` is gitignored and holds personal overrides and anything secret (for
  example, pointing a local server at a Neon test branch). `make setup` creates it
  from `.env.local.example`.
- Precedence everywhere (Makefile via `scripts/with-env.sh`, Docker Compose, the
  Rust launcher via dotenvy): **real environment > `.env.local` > `.env`**. Values
  containing `$` use single quotes, which every loader reads literally.
- Production never reads `.env` files. Config comes from the host's secret store
  (D20). The e2e server sets `CHARSHEET_NO_DOTENV=1` so local files can't leak in.
- The argon2 hashes in `.env` and `web/e2e/credentials.ts` are throwaway and not
  secrets. `.gitleaks.toml` allowlists argon2 hashes for that reason.

## D15 — Legacy app moved to `legacy/` (2026-12-14)
Upstream's Angular/Node app, with its root `package.json`, `Procfile`, Grunt, bower,
Travis and lint configs, moved into `legacy/` so it can't confuse pnpm, editors,
linters or hosting platforms. It stays as a reference until the rewrite reaches
parity, then gets deleted. The broken `Hacktoberfest2019-1` submodule entry (no
`.gitmodules`) was removed.

## D16 — `cargo deny` is the Rust supply-chain gate (2026-12-14)
`cargo audit` scans every entry in `Cargo.lock`. sqlx lists its unused MySQL and
SQLite drivers there, which drag in advisories (`rsa`, `libsqlite3-sys`) for
code that's never compiled (`cargo tree -i` confirms). `cargo deny` checks only
what's actually built, and also enforces licenses (permissive only), bans and
sources (crates.io only). Config: `deny.toml`. No advisory is ignored.

## D17 — What "100% coverage" means for the web app (2026-12-14)
Vitest (v8) requires 100% statements, branches, functions and lines for
everything in `web/src/lib/`. Route files (`src/routes/`) are thin wiring and are
covered by the Playwright e2e suite instead. Component tests run in real
Chromium (Vitest browser mode); plain logic runs in Node.

## D18 — Developer environment (2026-12-14)
- **Makefile is the interface** (`make help`). CI runs the same targets, so
  "passes locally" means "passes in CI". It's compatible with GNU Make 3.81 and
  bash 3.2, the versions macOS ships.
- `make setup` is idempotent: it installs pinned cargo tools, JS deps and
  Chromium, starts the databases, warms the build, and installs git hooks. It
  never uses sudo. `make doctor` explains problems with fix hints, including
  WSL repos on `/mnt/c` (slow, breaks file watching).
- Pinned toolchains: `rust-toolchain.toml` (Rust 1.100.1), `.node-version` (26),
  `packageManager` (pnpm 10.32.1), cargo tool versions in `scripts/setup.sh`
  (CI pins the same), and the Postgres image tag in `compose.yaml`.
- Docker Compose project name is fixed (`charsheet`), so cleanup is scoped to this
  project and never touches other containers, volumes or images. Destructive
  targets (`db-reset`, `distclean`) ask first; `FORCE=1` skips the prompt.
- Two databases: `db` (persistent volume, dev data) and `db-test` (tmpfs,
  durability off: fast, and nothing survives a restart). Rust integration tests
  get a fresh DB per test; e2e gets a fresh `charsheet_e2e` per run, on its own
  port (8010), so it can run alongside `make dev`.
- `make dev` runs watchexec (API restarts on backend changes) and Vite (hot
  reload) under concurrently. One Ctrl-C stops both. Vite proxies `/api`,
  `/login`, `/logout` and `/healthz` to the API, so the browser sees one origin.
- Line endings are LF everywhere (`.gitattributes`). Supported platforms: Linux,
  macOS, WSL2. Native Windows shells are not supported (doctor says so).
- Rust edition 2024 with workspace lints (`unsafe_code = forbid`, clippy
  `-D warnings` in CI). argon2/blake2/sha2 are optimised even in debug builds,
  which keeps logins and tests fast.

## D19 — Quality gates, in order (2026-12-14)
| Stage | What | Budget |
|---|---|---|
| pre-commit (lefthook) | format check, ESLint on staged files, block `fixtures/private/` and `.env.local`, gitleaks on staged changes (if installed) | ≤5 s |
| pre-push (lefthook) | clippy, svelte-check, ESLint/Prettier, Rust unit tests, web unit + component tests (no Docker) | ≤60 s |
| CI ① | lint and typecheck ‖ security (full-history gitleaks, cargo deny, pnpm audit) | ~2 min |
| CI ② | Rust tests + 100% coverage vs real Postgres ‖ web tests + 100% coverage | ~3 min |
| CI ③ | Playwright e2e (desktop + mobile, axe) against the built app | ~3 min |
| CI ④ | release build, uploaded as an artifact | ~2 min |
| `CI passed` | single required status check for branch protection | n/a |
| deploy | only from `master`, only after `CI passed`, behind an approval environment (D20) | n/a |
Git has no pre-add hook; pre-commit checking staged files covers it. Actions are
pinned to commit SHAs, and the workflow token is read-only.

## D20 — Hosting: Render (free) + Neon (free); supersedes D6 (2026-12-14)
Shuttle is shutting down: its docs say "Shuttle is ceasing operations", sign-ups
are gone, and the pricing page returns 404. Requirement from the user: **free,
no card**, for a personal app used a few times a month.
- **Database: Neon Free.** Permanent, no card, 1 GB/project, scale-to-zero after
  5 minutes (wakes in a few hundred ms), and hitting limits never deletes data.
  Connects over TLS (sqlx `tls-rustls` is already enabled).
- **Server: Render Free web service** (Docker). $0, 512 MB RAM. It sleeps after
  15 minutes idle and takes about a minute to wake, which is acceptable at this
  usage. 750 free hours a month covers one always-on service.
- Rejected: Render's free Postgres (deleted 30 days after creation), Fly.io (needs
  a card), Google Cloud Run (needs a billing account), Koyeb (no free compute;
  being acquired).
- **Backups:** Neon Free keeps only a 6-hour history, so a scheduled GitHub
  Actions job will `pg_dump` nightly (RTM DATA-5).
- Deploy is wired up after the Dockerfile exists. Images are built in CI and
  deploys gated per D19. Details are recorded when implemented.
- With Shuttle gone, D10's reason for staying on sqlx 0.8 no longer applies.
  Upgrading to sqlx 0.9 (Rust 1.94+, which we now have) is an optional follow-up.

## Workflow
- Small, reviewable steps. Claude never runs git; the user commits.
- Requirements, status and issues are tracked in [RTM.md](RTM.md). Every PR updates it.

## Open items
Moved to [RTM.md](RTM.md), which tracks every open requirement and issue.
