#!/usr/bin/env bash
# One-time (and safe to repeat) developer setup: `make setup`.
# Installs pinned tools, dependencies and browsers, starts the databases and
# installs git hooks. Never uses sudo and never touches anything outside this
# repository except per-user tool caches (~/.cargo, ~/.cache).
#
#   SKIP_HOOKS=1 make setup   # don't install git hooks
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

# Pinned versions of the cargo tools the Makefile uses. Bump deliberately.
CARGO_LLVM_COV_VERSION=0.9.4
CARGO_DENY_VERSION=0.22.3
WATCHEXEC_VERSION=2.9.1
CARGO_MUTANTS_VERSION=27.1.0

step() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }
die() { printf '\033[31merror:\033[0m %s\n' "$1" >&2; exit 1; }

step "Checking prerequisites"
have docker || die "docker not found. Install Docker: https://docs.docker.com/get-docker/"
docker info >/dev/null 2>&1 || die "Docker isn't running. Start Docker Desktop (or the docker service) and re-run."
have rustup || die "rustup not found. Install it from https://rustup.rs"
have node || die "node not found. Install Node 24+ (see .node-version)."
have pnpm || die "pnpm not found. Install it: npm install -g pnpm"

step "Local config"
if [[ -f .env ]]; then
	echo ".env already exists (left untouched)"
else
	cp .env.example .env
	echo "Created .env from .env.example (gitignored; never committed)"
fi
if [[ -f .env.local ]]; then
	echo ".env.local already exists (left untouched)"
else
	cp .env.local.example .env.local
	echo "created .env.local from .env.local.example"
fi

step "Rust toolchain (rust-toolchain.toml)"
rustup show active-toolchain || rustup toolchain install
rustup component add llvm-tools-preview rustfmt clippy >/dev/null

# install_cargo_tool <crate> <version>: skip if exactly that version is installed.
install_cargo_tool() {
	local crate="$1" version="$2"
	if cargo install --list | grep -q "^$crate v$version:"; then
		echo "$crate $version ✔"
		return
	fi
	echo "installing $crate $version ..."
	if have cargo-binstall; then
		cargo binstall --no-confirm --locked "$crate@$version"
	else
		cargo install --locked "$crate@$version"
	fi
}

step "Cargo tools (pinned)"
install_cargo_tool cargo-llvm-cov "$CARGO_LLVM_COV_VERSION"
install_cargo_tool cargo-deny "$CARGO_DENY_VERSION"
install_cargo_tool watchexec-cli "$WATCHEXEC_VERSION"
install_cargo_tool cargo-mutants "$CARGO_MUTANTS_VERSION"

step "JavaScript dependencies"
pnpm install --frozen-lockfile

step "Playwright browser"
pnpm --dir web exec playwright install chromium
# Browsers need system libraries on Linux. Check by actually launching one.
if ! (cd web && node -e "require('playwright').chromium.launch().then((b) => b.close())") >/dev/null 2>&1; then
	echo "Chromium can't start: system libraries are missing. Install them once with:"
	echo "  sudo pnpm --dir web exec playwright install-deps chromium"
fi

step "Databases"
make --no-print-directory db-up

step "Warm build (first Rust build takes a few minutes)"
cargo build --locked

if [[ -n "${SKIP_HOOKS:-}" ]]; then
	step "Git hooks: skipped (SKIP_HOOKS set)"
else
	step "Git hooks"
	pnpm exec lefthook install
fi

step "Done"
cat <<'EOF'
Next:
  make dev       start the app at http://localhost:5173 (log in as dev / charsheet-dev)
  make test      run the fast test suites
  make check     run everything CI runs
  make doctor    if anything looks wrong
  make help      every command
EOF
