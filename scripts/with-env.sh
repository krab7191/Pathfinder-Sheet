#!/usr/bin/env bash
# Run a command with the project's environment loaded.
#
#   scripts/with-env.sh <command> [args...]
#
# Precedence (highest wins): variables already in the environment > .env.local > .env
# Files are parsed as shell assignments; quote values containing $ with SINGLE
# quotes. Works with bash 3.2 (macOS) and later.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

load_env_file() {
	local file="$1" line key
	[[ -f "$file" ]] || return 0
	while IFS= read -r line || [[ -n "$line" ]]; do
		line="${line%$'\r'}"                       # tolerate CRLF files from Windows editors
		[[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
		line="${line#export }"
		key="${line%%=*}"
		if [[ ! "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
			echo "with-env: ignoring malformed line in ${file#"$root"/}: $line" >&2
			continue
		fi
		# Only set variables that aren't already set (real env and .env.local win).
		if [[ -z "${!key+x}" ]]; then
			eval "export $line"
		fi
	done <"$file"
}

load_env_file "$root/.env.local"
load_env_file "$root/.env"

if [[ $# -eq 0 ]]; then
	echo "usage: scripts/with-env.sh <command> [args...]" >&2
	exit 64
fi
exec "$@"
