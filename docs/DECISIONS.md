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
- **No `.env` file is ever committed** (changed 2026-12-15; it used to be).
  `.gitignore` ignores `.env` and `.env.*`, and a pre-commit hook refuses to
  commit any of them. Only the templates are committed: `.env.example` (local
  defaults: ports, local DB URLs, log levels, a throwaway `dev` login
  `dev` / `charsheet-dev`) and `.env.local.example`. `make setup` and CI copy
  `.env.example` to `.env`.
- `.env.local` is gitignored and holds personal overrides and anything secret (for
  example, pointing a local server at a Neon test branch). `make setup` creates it
  from `.env.local.example`.
- Precedence everywhere (Makefile via `scripts/with-env.sh`, Docker Compose, the
  Rust launcher via dotenvy): **real environment > `.env.local` > `.env`**. Values
  containing `$` use single quotes, which every loader reads literally.
- Production never reads `.env` files. Config comes from the host's secret store
  (D20). The e2e server sets `CHARSHEET_NO_DOTENV=1` so local files can't leak in.
- The argon2 hashes in `.env.example` and `web/e2e/credentials.ts` are throwaway and not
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

## D21 — Security headers (2026-12-15)

Every response, including errors and redirects, carries a strict policy
(`backend/src/security.rs`):

- **CSP** `script-src 'self' 'sha256-…'`: no inline scripts except SvelteKit's
  bootstrap, allowed by its exact hash, read from the built `index.html` when
  the server starts. So a framework upgrade that changes that script still works
  without config edits. No `unsafe-eval`, `object-src 'none'`, `base-uri 'none'`,
  `form-action 'self'`, `frame-ancestors 'none'`. Inline *styles* stay allowed
  (Svelte uses them; style injection is low risk).
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, COOP and CORP
  `same-origin`, a Permissions-Policy that turns off camera, mic, location,
  payment and USB.
- **`Referrer-Policy: same-origin`, not `no-referrer`.** With `no-referrer`,
  Chrome sends `Origin: null` on form posts, and our CSRF check (D11) refused
  every login. The e2e suite caught this before it shipped.
- HSTS and `upgrade-insecure-requests` only when `COOKIE_SECURE` is on (https).
- `Cache-Control: no-store` on everything except content-hashed `/_app/immutable/`
  assets (`private, immutable`): private pages are never cached by anything.
- Every e2e test fails on any CSP violation or uncaught page error, so a
  framework change that breaks the policy can't pass CI.

## D22 — Login rate limiting (2026-12-15)

Failed sign-ins are counted in 15-minute windows under three keys
(`backend/src/ratelimit.rs`): client IP + username (5), client IP (20) and
username (50). Over the limit, the form says "Too many sign-in attempts. Please
wait N minutes" (HTTP 429 + `Retry-After`) and keeps the username.

- Checked **before** argon2, so a flood costs almost nothing.
- The per-user limit is loose on purpose: a strict one would let anyone lock
  the real owner out. A different IP can still sign in to a busy account.
- A correct password clears that IP's count for that account.
- In memory (fine for one instance; restarts reset it). Memory is bounded.
- Client IP is the TCP peer unless `CLIENT_IP_HEADER` names a header the hosting
  proxy sets; for lists like `X-Forwarded-For` the **last** entry is used (the
  first can be forged). Set it at deploy time (OPS-1), after checking what Render
  actually sends.
- **Render, measured 2026-12-15:** the TCP peer is `127.0.0.1` (Render's proxy),
  so without a header every visitor shared one bucket. `X-Forwarded-For` was
  `client, cloudflare, render-internal`, so its *last* entry is Render's internal
  `10.x` address: wrong here. `CF-Connecting-IP` held exactly the client, and
  Cloudflare answers any request that tries to supply it with a 403 (error 1000),
  so it can't be forged; `True-Client-IP` and `X-Forwarded-For` from the client
  pass straight through. **`CLIENT_IP_HEADER=cf-connecting-ip`** (`render.yaml`).

## D23 — Mutation testing, local only (2026-12-15)

cargo-mutants (Rust) and Stryker (TypeScript and Svelte) via `make mutants`.
Never in CI or hooks: it reruns the suite once per mutant. Run it every week or
two, and before big releases. Baseline on 2026-12-15: web 100% (39 killed, 2
timeouts); Rust: see RTM DEV-12. Findings so far: the error classes' `name`
was untested; the "two limits trip at once" path in the rate limiter was
untested. Both now have tests.

Vitest's browser test server now takes any free port (`test.api.port: 0`), so
parallel runs don't collide on its fixed default.

## D24 — Roles, the admin page, and the account-security model (2026-12-15)

**Roles.** Two, and only two: `user` and `admin` (a Postgres enum). Admins manage
*accounts*; they get no access to anyone's characters, theirs only. Ownership,
not roles, is what keeps users apart (SEC-12): every character query will be
scoped to the signed-in user inside the SQL, and someone else's character will
be an ordinary 404.

**Admin page (`/admin`).** Add a user → the server generates a password like
`k7xq-m2pd-9wzr-c4tn` (16 symbols from 31 unambiguous ones, ~79 bits), returns it
once, and never stores or logs it. The admin hands it over. Also: reset password,
disable/enable, make admin/user, remove.
- Disable ends their sessions at once and blocks sign-in (looks like a wrong
  password); data kept. Remove deletes the account and everything it owns.
- Reset and disable end all the user's sessions (AUTH-22).
- An admin can't reset, disable, demote or remove themselves, so there's always
  at least one admin and no lock-out by accident.
- Non-admins get the *same* 404 as any unknown API path: they can't tell the
  admin API exists. The page also says "This page is for admins."
- The bootstrap user is an admin; on existing installs, migration 0002 makes the
  first account an admin.

**Account security, agreed with the owner (to build next, AUTH-19..21):**
- **Passkeys** (WebAuthn): sign in without a password.
- **Two-factor codes** from any authenticator app (TOTP, RFC 6238), with one-time
  recovery codes.
- **No SMS or email**: both need a paid third-party service.
- **Self-service password recovery only for people with 2FA**, and it needs a
  **passkey or a one-time recovery code**, *not* just the authenticator code. If an
  authenticator code alone could reset the password, someone holding the phone
  could reset it and then pass the second factor with that same phone, so it
  would be one factor, not two. Everyone else asks an admin for a reset.

## D25 — Release pipeline: one tested image, deployed by digest (2026-12-15)

- **Image:** `Dockerfile` builds the Svelte app and the Rust server, then copies
  both into Google's distroless `cc-debian13:nonroot` base: no shell, no package
  manager, not root, ~57 MB. Every base image is pinned by tag *and* digest;
  Dependabot (`docker` ecosystem) proposes updates.
- **CI job "Container image"** builds it, runs it against Postgres and runs
  `scripts/smoke.sh` on it (health, redirects, login form, security headers, API
  401). On `master` it is pushed to `ghcr.io/krab7191/pfchar`, tagged with the
  commit and `latest`.
- **CI job "Deploy"** runs only on `master`, after "CI passed". It calls Render's
  deploy hook with `imgURL=…@sha256:<digest>`, so Render runs exactly the bytes
  CI tested (Render never builds from source). It then waits until `/version`
  reports the new commit and reruns the smoke test against the live site. It is
  skipped, with a warning, until the `RENDER_DEPLOY_HOOK` secret exists.
- **Render** (`render.yaml` Blueprint): free web service `pfchar`, Oregon, health
  check `/healthz`, `PORT` 10000. Secrets (`DATABASE_URL`, bootstrap admin) are
  entered in Render, never in the repo.
- **Neon**: Postgres 18, AWS us-west-2 (Oregon, next to Render). Use the
  *direct* connection string (not the pooled one): migrations take an advisory
  lock, which transaction pooling doesn't support.
- **Versions** (checked 2026-12-15): Rust 1.100.1, Node 26.15, pnpm 10.34.10,
  Postgres 18.7 locally to match Neon (17.8 was behind on patches). Known major
  upgrades not yet taken, with no known vulnerabilities in the current versions:
  sqlx 0.9, argon2 0.6 + sha2 0.11 (RustCrypto), base64 0.23, TypeScript 7,
  pnpm 12. RTM DEV-15.
- `/version` is public: a commit hash says nothing the public repo doesn't.
- Logging at debug level records which proxy headers carry the client address,
  to pick `CLIENT_IP_HEADER` from evidence rather than guesswork (D22).

## Workflow
- Small, reviewable steps. Claude never runs git; the user commits.
- Requirements, status and issues are tracked in [RTM.md](RTM.md). Every PR updates it.

## Open items
Moved to [RTM.md](RTM.md), which tracks every open requirement and issue.

## D26 — Characters: one JSON sheet per row, two walls of isolation (2026-12-15)
- `characters(id UUID, owner_id, data JSONB, name, revision, created_at, updated_at)`.
  The sheet is one JSON document, so imports keep every field (D9) and homebrew
  needs no migration (DATA-2). `name` is a generated column derived from
  `data.name` (trimmed, ≤100 chars, default "Unnamed character").
- **Wall 1:** every query filters `owner_id` from the session; the request can
  never name an owner (`deny_unknown_fields`). Anything not yours, existing or
  not, and malformed ids, are the same 404 `{"error":"Not found."}`. Admins get
  no access either (SEC-13).
- **Wall 2 (row-level security):** character queries run in a transaction that
  sets `charsheet.user_id` and `SET LOCAL ROLE charsheet_owner_scoped`, a role
  with no special privileges (not superuser, no BYPASSRLS, no login). So the
  policy applies even though the local Docker user is a superuser and hosted
  roles may bypass RLS. `FORCE ROW LEVEL SECURITY` also covers the table owner;
  with no user set, the scoped role sees nothing. Tests run deliberately careless
  queries (no `WHERE`) as that role and prove they only reach the owner's rows.
- **Random UUIDs** (SEC-15). **Optimistic concurrency:** a save names the
  revision it edited; a stale save is a 409 with "Reload to get the latest
  version", never a silent overwrite (two tabs, phone and laptop).
- Limits: 256 KB per request, 200 characters per account (free 0.5 GB database).
- Imports drop the old site's storage keys (`_id`, `__v`, `user`, `$resolved`,
  `$promise`), so an import can't carry someone else's identity.

## D27 — Rules engine: the sheet calculates, the player chooses (2026-12-15)
Owner's requirement: interface tightly with the Pathfinder 1e rules; assume
nothing; calculate and fill in everything the rules determine, so the player
does as little by hand as possible; rules text in tooltips and helper text so
nobody has to flip to another tab.
- **Inputs vs derived.** The sheet stores only what the player decides or the
  table rolls: ability scores (rolled/bought), race, classes and levels (with
  favoured-class choices), HP rolls, skill ranks, feats, traits, gear and what's
  equipped, active effects (spells, conditions, buffs), spells known/prepared.
  Everything the rules determine is computed, never typed: ability modifiers,
  BAB, saves, HP, AC/touch/flat-footed, CMB/CMD, initiative, attack and damage
  lines, skill totals (class skill +3, armour check penalty, size), carrying
  capacity and load, spells per day and save DCs, skill ranks available.
- **Every number explains itself:** hover/tap shows its breakdown (each
  contribution, its bonus type and source) and the governing rule text.
- **Stacking follows the Core Rulebook:** bonuses of the same type don't stack
  (highest applies), except dodge, untyped and circumstance (from different
  sources); penalties stack. Implemented once, in one module, and tested with
  worked examples from the rulebook.
- **No silent overrides.** Anything the engine can't know (a GM ruling, an
  unusual item) is entered as a named, typed adjustment that shows up in the
  breakdown, not by overwriting a total.
- **Pure TypeScript module** (`web/src/lib/rules/`), no UI and no I/O, 100%
  covered and mutation-tested. Each rule cites its source (book + page or PRD
  section) in a comment, and its tests use the book's own examples.
- **Rules data and text** come from Open Game Content only. Source of truth:
  Archives of Nethys (aonprd.com), Paizo's licensed reference, which holds only
  official content; every encoded rule cites its page. d20pfsrd.com's
  spreadsheets may be used for bulk data, filtered to Paizo sources only (it
  also republishes third-party content, which is excluded). The app
  ships the OGL 1.0a text and Section 15 notices for every source used, and no
  Product Identity. Scope grows in order: Core Rulebook races, classes, skills,
  feats, equipment, spells; then other books on request.
- Character data gets `"schema": 2`. Old free-text sheets (and imports from the
  old site) are migrated into inputs where they map cleanly; anything that
  doesn't is kept and shown as notes, never dropped (DATA-3).

## D28 — Test once: `master` reuses a passing PR run for identical code (2026-12-15)
CI used to run every check twice per change: on the pull request, then again on
the merge commit. On `master`, the first job ("Already tested?") now looks up the
pull request the commit came from. If that PR's head has the **same git tree**
(byte-identical files) and the CI workflow passed for it, lint, security, tests
and e2e are skipped; the image is still built, smoke-tested, published and
deployed from the merge commit. Otherwise everything runs as before.
- Safe because the PR run tested the PR merged into its base; when the PR head's
  tree equals the merge commit's tree, that is exactly the code that ships.
- A PR that was behind `master` when merged has a different tree, so it gets the
  full run. Turning on "Require branches to be up to date before merging" in the
  ruleset makes the fast path the normal case.
- `CI passed` accepts "skipped" for the test stages only when "Already tested?"
  said so; the image stage must always succeed. Checked against the real history:
  both merges so far would have taken the fast path.
- Merge queues would also solve this, but need an organization-owned repo.

## D29 — Deities and other setting names: open question (2026-12-15)
Alignment is now one of the nine from the Core Rulebook. Deity stays free text
for now. Golarion deity names (and places, ethnic languages) are very likely
Product Identity, which the OGL does not license (OGL 1.0a §1(e), §7). Paizo's
Community Use Policy might allow them in a free, non-commercial app with a
notice, but its pages returned 403 when checked, and Archives of Nethys states
its own content "is not available for use under Paizo's Community Use License".
Until the policy text is read and the owner decides, no Golarion names ship.

## D30 — The look (2026-12-15)
Fantasy, but quiet and readable: parchment and ink in light mode, leather and
lamplight in dark mode, framed panels like a printed sheet, Cinzel for
headings (SIL OFL 1.1, self-hosted 23 KB subset at /fonts, licence alongside),
a book serif for text. Plain CSS tokens in `web/src/app.css`, no framework or
images. Every text colour pair meets WCAG AA (most AAA). The font is public
and cached for a year by versioned file name; everything else stays `no-store`.
