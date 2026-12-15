# Contributing

Everything you need to work on charsheet without asking anyone. If something
here is wrong or missing, fixing this file is a welcome first PR.

## Contents

- [Setup](#setup)
- [Repository layout](#repository-layout)
- [Daily workflow](#daily-workflow)
- [Configuration](#configuration)
- [Testing](#testing)
- [Quality gates](#quality-gates)
- [Making a change](#making-a-change)
- [Platform notes](#platform-notes)
- [Troubleshooting](#troubleshooting)

## Setup

Prerequisites (install these yourself, once):

| Tool | Version | Install |
|---|---|---|
| Docker (with Compose v2) | Compose 2.24+ | [Docker Desktop](https://docs.docker.com/get-docker/) or Docker Engine |
| rustup | any | <https://rustup.rs>. Don't use a distro Rust package; `rust-toolchain.toml` pins the exact Rust version and rustup installs it. |
| Node | 24+ (we use 26, see `.node-version`) | [fnm](https://github.com/Schniz/fnm), [mise](https://mise.jdx.dev) or nvm; all read `.node-version` |
| pnpm | 10.34+ | `npm install -g pnpm@10` |

Then:

```sh
make setup
```

This is safe to re-run at any time. It:
1. creates your `.env.local` from `.env.local.example` (if you don't have one),
2. installs the pinned Rust toolchain and cargo tools (`cargo-llvm-cov`, `cargo-deny`, `watchexec`),
3. installs JavaScript dependencies and Playwright's Chromium,
4. starts the dev and test databases,
5. warms the Rust build,
6. installs git hooks (skip with `SKIP_HOOKS=1 make setup`).

It never uses `sudo`. If Chromium can't start on Linux, it prints the one
command that installs the missing system libraries.

Run `make doctor` whenever something seems off.

## Repository layout

```
backend/            Rust API server (axum + sqlx)
  src/lib.rs        build_router(), prepare(): everything testable lives in the library
  src/main.rs       tiny launcher (the only file excluded from coverage)
  migrations/       SQL migrations, applied automatically at startup
  tests/api.rs      HTTP-level tests against real Postgres
web/                SvelteKit front end (static SPA, served by the Rust server in production)
  src/lib/          all logic and components (100% unit-coverage gate)
  src/routes/       thin page wiring (covered by e2e)
  e2e/              Playwright end-to-end + accessibility tests
scripts/            setup, doctor, e2e and env-loading helpers used by the Makefile
docs/               decisions, requirements (RTM) and background
fixtures/private/   your real character data. Gitignored; never committed.
legacy/             the original Angular/Node app, for reference only
```

## Daily workflow

```sh
make dev          # API on :8000 (restarts on change) + web on :5173 (hot reload)
```

Open <http://localhost:5173> and sign in as **dev / charsheet-dev**. Vite
proxies API calls to the Rust server, so cookies and security checks behave as
they do in production. One Ctrl-C stops everything.

Other useful targets (`make help` lists them all):

| Target | |
|---|---|
| `make dev-api` / `make dev-web` | run one half only |
| `make run` | production build, served exactly as in production (Rust serves the built app) |
| `make db-psql` | psql shell on the dev database |
| `make db-reset` | wipe local dev data (asks first) |
| `make hash-password` | create a password hash for a real user (see `CHARSHEET_BOOTSTRAP_*`) |
| `make down` | stop containers, keep data |
| `make clean` / `make distclean` | remove build output / also containers, volumes, node_modules (asks first) |

Cleanup commands only ever touch this project's containers and volumes.

## Configuration

| File | Committed? | Purpose |
|---|---|---|
| `.env.example` | yes | Template: local defaults (ports, local DB URLs, the throwaway `dev` login). No secrets. |
| `.env` | **never** | Created by `make setup` from `.env.example`. Gitignored; the commit hook refuses it. |
| `.env.local` | **never** | Your overrides and secrets. Created by `make setup` from `.env.local.example`. |

Precedence, everywhere: **real environment > `.env.local` > `.env`**.

Examples of things to put in `.env.local`:
- different ports if 8000/5173/55432 are taken on your machine,
- `DATABASE_URL` pointing at a Neon branch to test against a production-like database,
- `RUST_LOG=debug`.

Values containing `$` (like password hashes) must be in single quotes.
Production never reads either file (see [D14](docs/DECISIONS.md)).

## Testing

| Command | What | Needs |
|---|---|---|
| `make test` | all fast suites | Docker (test DB) |
| `make test-rust` | Rust unit + integration tests | Docker |
| `make test-web` | web unit (Node) + component (Chromium) tests | n/a |
| `make coverage` | both suites with the **100% gates** | Docker |
| `make e2e` | builds the real app, runs Playwright on desktop and mobile, with axe accessibility checks | Docker |

Pass extra arguments with `ARGS`, for example:

```sh
make test-rust ARGS="sessions"      # only tests matching "sessions"
make e2e ARGS="--ui"                # Playwright's interactive UI
make e2e ARGS="--project=mobile"
```

How test isolation works:
- Rust integration tests each get a **fresh database** on the in-memory test
  server (`db-test`). They never touch your dev data.
- `make e2e` creates a fresh `charsheet_e2e` database every run and runs its own
  server on port 8010, so it works while `make dev` is running. Playwright starts
  and stops that server, so nothing is left running.

Writing tests:
- Backend: pure logic gets unit tests in the module (`#[cfg(test)]`). HTTP
  behaviour goes in `backend/tests/api.rs` using `#[sqlx::test]`.
- Web: logic in `web/src/lib/*.ts` with `*.spec.ts` (Node). Components get
  `*.svelte.spec.ts` (real browser). Keep route files thin.
- User-visible flows: add to `web/e2e/*.e2e.ts`, and call `expectAccessible(page)`
  on every new screen.

Coverage rules and the reasons behind them: [D12](docs/DECISIONS.md) (Rust), [D17](docs/DECISIONS.md) (web).

### Mutation testing (local, every week or two)

Coverage says a line *ran*; mutation testing says a test would *notice if it
were wrong*. The tools make small deliberate bugs (`<` → `<=`, `&&` → `||`,
delete a statement, return a default) and rerun the tests. A mutant that
survives is a bug your tests would miss. It is slow, so it never runs in CI or
the git hooks ([D23](docs/DECISIONS.md)).

| Command | What | Time |
|---|---|---|
| `make mutants-web` | Stryker on `web/src/lib`; report at `web/reports/mutation/index.html` | ~15 s |
| `make mutants-rust` | cargo-mutants on `backend/src`; results in `mutants.out/` | minutes |
| `make mutants-rust FILE=backend/src/auth.rs` | one file only | faster |
| `make mutants` | both | |

`MUTANTS_JOBS=4` runs more in parallel (each job needs its own build, so ~2 GB
of disk per job). For each survivor, either add a test that kills it or, if the
mutated code behaves the same, simplify the code. Survivors that are genuinely
equivalent can be listed in `exclude_re` in `.cargo/mutants.toml`, with a comment
saying why.

## Quality gates

From fastest to slowest (details in [D19](docs/DECISIONS.md)):

1. **pre-commit** (≤5 s, staged files only): formatting, ESLint, blocks
   `fixtures/private/` and `.env.local`, secret scan if `gitleaks` is installed.
2. **pre-push** (≤60 s, no Docker): clippy, type checks, lint, Rust unit tests, web tests.
3. **CI**, in stages: lint + security → Rust and web tests with coverage →
   e2e → release build → **CI passed** (the required check on `master`).
4. **Deploy** only from `master`, after CI passes.

Run `make check` before pushing to run everything CI runs. In a real emergency
you can skip hooks once with `LEFTHOOK=0 git commit …`; CI still checks everything.

## Making a change

1. Branch from `master`.
2. Small, focused commits. Run `make fmt` and `make test` as you go.
3. If the change adds, completes or alters a requirement, update its row in
   [docs/RTM.md](docs/RTM.md) in the same PR. Significant choices get a new
   entry in [docs/DECISIONS.md](docs/DECISIONS.md) (append only; supersede, don't edit).
4. `make check`, then open a PR. The template has a short checklist.

Never commit real character data, `.env.local`, or anything secret. Hooks and CI
will stop you, but don't rely on that.

## Deploying

Nobody deploys by hand. Merging to `master` runs CI; if everything passes, the
"Container image" job pushes the tested image to GHCR and the "Deploy" job tells
Render to run exactly that image (by digest), waits for it, and smoke-tests the
live site at https://pfchar.onrender.com ([D25](docs/DECISIONS.md)).

| | |
|---|---|
| `make image` | build the production image locally |
| `make image-smoke` | build it, run it against the test DB, check it, remove it |
| `scripts/smoke.sh https://pfchar.onrender.com` | check the live site |

Rolling back: Render dashboard → pfchar → Events → pick an earlier deploy →
Rollback (the free plan keeps the last two).

Free-plan notes: the site sleeps after 15 idle minutes and the first visit after
that takes about a minute. Neon's free database pauses too and wakes in well under
a second.

## Platform notes

### Windows
Use **WSL2** (Ubuntu). Native Windows shells (PowerShell, cmd, Git Bash) aren't
supported, and `make doctor` will say so.

- Clone **inside the Linux filesystem** (for example `~/code/charsheet`), not under
  `/mnt/c/...`. The Windows filesystem is roughly 10x slower from WSL and breaks
  file watching. `make doctor` warns about this.
- Docker Desktop with the WSL2 backend works out of the box.
- Line endings are forced to LF by `.gitattributes`, so `core.autocrlf` settings can't
  break scripts.

### macOS
The Makefile and scripts work with the stock GNU Make 3.81 and bash 3.2. Docker
Desktop, OrbStack or Colima all work.

### Linux
If Playwright's Chromium won't start, run the command `make setup` prints:
`sudo pnpm --dir web exec playwright install-deps chromium`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Anything | `make doctor` |
| `port … is already in use` | Something else uses the port. Stop it, or move ours in `.env.local` (see `.env.local.example`). |
| API: `could not connect to the database` | `make db-up`. Check that Docker is running. |
| Web dev server fails with `Port 5173 is in use` | Another Vite instance is running. We use `strictPort` on purpose so the proxy can't silently break. |
| Login works on :8000 but not :5173 | Make sure you're using `make dev` (it sets `API_ORIGIN`), and check `BIND`/`API_ORIGIN` match in `.env.local`. |
| Weird state in the dev DB | `make db-reset` |
| Tests fail only in CI | Run `make check` locally. CI runs exactly those targets. |
| Hooks too slow / failing | `make fmt` fixes formatting. Report slow hooks: pre-commit must stay under 5 s. |
