#!/usr/bin/env bash
# Diagnose the development environment: `make doctor`.
# Prints one line per check with a fix hint, and exits non-zero if anything
# required is missing. Safe to run any time; it changes nothing.
# Compatible with bash 3.2 (macOS default) and later.
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
	green=$'\e[32m' red=$'\e[31m' yellow=$'\e[33m' dim=$'\e[2m' reset=$'\e[0m'
else
	green='' red='' yellow='' dim='' reset=''
fi
failures=0
ok()   { printf '  %s✔%s %s\n' "$green" "$reset" "$1"; }
warn() { printf '  %s!%s %s\n    %s↳ %s%s\n' "$yellow" "$reset" "$1" "$dim" "$2" "$reset"; }
fail() { printf '  %s✖%s %s\n    %s↳ %s%s\n' "$red" "$reset" "$1" "$dim" "$2" "$reset"; failures=$((failures + 1)); }
section() { printf '\n%s\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

# version_ge 1.2.3 1.2.0 -> true. Pure bash, no `sort -V` (missing on older macOS).
version_ge() {
	local IFS=.
	local -a a=($1) b=($2)
	local i
	for ((i = 0; i < 3; i++)); do
		local x=${a[i]:-0} y=${b[i]:-0}
		x=${x%%[!0-9]*} y=${y%%[!0-9]*}
		((10#${x:-0} > 10#${y:-0})) && return 0
		((10#${x:-0} < 10#${y:-0})) && return 1
	done
	return 0
}

# Is something listening on 127.0.0.1:$1? (bash /dev/tcp works on Linux and macOS.)
port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# Read a value the same way the app does (environment > .env.local > .env).
env_value() { ./scripts/with-env.sh bash -c "printf '%s' \"\${$1:-}\""; }

section "Platform"
os="$(uname -s)"
case "$os" in
	Linux)
		if grep -qi microsoft /proc/version 2>/dev/null; then
			ok "Linux (WSL2)"
			case "$root" in
				/mnt/*) warn "Repository is on the Windows filesystem ($root)" \
					"Move it into the Linux filesystem (e.g. ~/code). /mnt/c is ~10x slower and breaks file watching." ;;
			esac
		else
			ok "Linux"
		fi ;;
	Darwin) ok "macOS" ;;
	MINGW* | MSYS* | CYGWIN*)
		fail "Native Windows shell ($os)" "Use WSL2 or the devcontainer. See CONTRIBUTING.md#windows." ;;
	*) warn "Unrecognised OS: $os" "Linux, macOS and WSL2 are supported." ;;
esac
if [[ "${BASH_VERSINFO[0]}" -lt 3 ]]; then
	fail "bash ${BASH_VERSION}" "bash 3.2 or newer is required."
fi
if have make; then ok "make $(make --version 2>/dev/null | head -1 | awk '{print $NF}')"; fi

section "Required tools"
if have docker; then
	if docker info >/dev/null 2>&1; then
		ok "Docker daemon running"
	else
		fail "Docker is installed but the daemon isn't running" "Start Docker Desktop (or: sudo systemctl start docker)."
	fi
	compose_v="$(docker compose version --short 2>/dev/null || true)"
	if [[ -z "$compose_v" ]]; then
		fail "docker compose (v2) not found" "Install Docker Compose v2: https://docs.docker.com/compose/install/"
	elif version_ge "${compose_v#v}" 2.24.0; then
		ok "docker compose $compose_v"
	else
		fail "docker compose $compose_v is too old" "Need 2.24+ (multiple --env-file, --wait). Update Docker."
	fi
else
	fail "docker not found" "Install Docker Desktop or Docker Engine: https://docs.docker.com/get-docker/"
fi

if have rustup; then
	want="$(sed -n 's/^channel *= *"\(.*\)"/\1/p' rust-toolchain.toml)"
	if rustup toolchain list 2>/dev/null | grep -q "^$want"; then
		ok "Rust $want (pinned in rust-toolchain.toml)"
	else
		warn "Rust $want not installed yet" "It installs automatically on the next cargo command, or run: make setup"
	fi
else
	fail "rustup not found" "Install from https://rustup.rs (don't use a distro Rust package)."
fi

if have node; then
	node_v="$(node --version)"
	if version_ge "${node_v#v}" 24.0.0; then ok "Node $node_v"; else fail "Node $node_v is too old" "Need Node 24+. See .node-version (fnm/nvm/mise/volta all read it)."; fi
else
	fail "node not found" "Install Node 24+ (we recommend fnm or mise; both read .node-version)."
fi

if have pnpm; then
	pnpm_v="$(pnpm --version)"
	if version_ge "$pnpm_v" 10.32.0; then ok "pnpm $pnpm_v"; else fail "pnpm $pnpm_v is too old" "Need 10.32+: npm install -g pnpm@latest"; fi
else
	fail "pnpm not found" "npm install -g pnpm   (or see https://pnpm.io/installation)"
fi

section "Project tools (installed by make setup)"
for tool in cargo-llvm-cov cargo-deny watchexec cargo-mutants; do
	if have "$tool"; then ok "$tool"; else fail "$tool missing" "make setup"; fi
done
if [[ -d node_modules && -d web/node_modules ]]; then ok "JavaScript dependencies installed"; else fail "JavaScript dependencies missing" "make setup   (or: pnpm install)"; fi
browsers="${PLAYWRIGHT_BROWSERS_PATH:-$([[ "$os" == Darwin ]] && echo "$HOME/Library/Caches/ms-playwright" || echo "$HOME/.cache/ms-playwright")}"
if compgen -G "$browsers/chromium*" >/dev/null; then ok "Playwright Chromium"; else fail "Playwright Chromium missing" "make setup   (or: pnpm --dir web exec playwright install chromium)"; fi

section "Configuration"
if [[ -f .env ]]; then ok ".env (committed defaults)"; else fail ".env missing" "It's committed to the repo. Restore it from git."; fi
if [[ -f .env.local ]]; then ok ".env.local (your overrides)"; else warn ".env.local missing" "Optional. make setup creates it from .env.local.example."; fi
if [[ -f .git/hooks/pre-commit ]] && grep -q lefthook .git/hooks/pre-commit 2>/dev/null; then
	ok "git hooks installed"
else
	warn "git hooks not installed" "make hooks   (formats/lints staged files before each commit)"
fi

section "Ports"
check_port() { # name port owned_by_compose_service
	local name="$1" port="$2" service="${3:-}"
	if [[ -z "$port" ]]; then return; fi
	if ! port_in_use "$port"; then
		ok "$name port $port is free"
	elif [[ -n "$service" ]] && have docker && docker compose ps --status running --services 2>/dev/null | grep -qx "$service"; then
		ok "$name port $port (our $service container)"
	else
		warn "$name port $port is in use by another program" "Stop it, or move ours in .env.local (see .env.local.example)."
	fi
}
bind="$(env_value BIND)"
check_port "API" "${bind##*:}"
check_port "Web" "$(env_value WEB_PORT)"
check_port "E2E" "$(env_value E2E_PORT)"
check_port "Dev DB" "$(env_value DB_PORT)" db
check_port "Test DB" "$(env_value TEST_DB_PORT)" db-test

echo
if ((failures > 0)); then
	printf '%s%d problem(s) found.%s Fix the ✖ items above, then re-run make doctor.\n' "$red" "$failures" "$reset"
	exit 1
fi
printf '%sAll good.%s\n' "$green" "$reset"
