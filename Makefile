# charsheet developer commands. Run `make` (or `make help`) to list them.
#
# Works with GNU Make 3.81+ (the version macOS ships) and bash 3.2+.
# Every target loads configuration the same way the app does:
#   real environment > .env.local > .env
# CI runs these same targets, so "passes locally" means "passes in CI".

SHELL := bash
.DEFAULT_GOAL := help
MAKEFLAGS += --no-print-directory

WITH_ENV := ./scripts/with-env.sh
COMPOSE  := docker compose $(if $(wildcard .env),--env-file .env) $(if $(wildcard .env.local),--env-file .env.local)
WEB      := pnpm --dir web
CARGO    := cargo

# Extra arguments for test runners, e.g. make e2e ARGS="--ui"  or  make test-rust ARGS="sessions"
ARGS ?=

.PHONY: help setup doctor hooks \
	dev dev-api dev-web build run \
	db-up db-test-up db-psql db-logs db-reset \
	test test-rust test-web coverage coverage-rust coverage-web e2e \
	lint fmt fmt-check clippy web-lint web-check audit secrets check ci \
	image image-smoke \
	mutants mutants-rust mutants-web \
	hash-password down clean distclean

##@ Getting started

help: ## Show this list
	@awk 'BEGIN {FS = ":.*##"; printf "Usage: make \033[36m<target>\033[0m\n"} \
		/^[a-zA-Z0-9_-]+:.*##/ { printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2 } \
		/^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) }' $(MAKEFILE_LIST)

setup: ## One-time setup: tools, deps, browsers, databases, git hooks (safe to re-run)
	@./scripts/setup.sh

doctor: ## Check your environment and explain how to fix problems
	@./scripts/doctor.sh

hooks: ## Install git hooks (format/lint staged files on commit)
	@pnpm exec lefthook install

##@ Develop

dev: db-up ## Run API (auto-restart) + web (hot reload): http://localhost:5173
	@$(WITH_ENV) pnpm exec concurrently --kill-others --names api,web --prefix-colors blue,magenta \
		"$(MAKE) dev-api" "$(MAKE) dev-web"

dev-api: ## Run only the API, restarting on backend changes
	@$(WITH_ENV) watchexec --restart --stop-signal SIGTERM --stop-timeout 5s \
		--watch backend --exts rs,toml,sql --debounce 300ms -- $(CARGO) run -p charsheet-server

dev-web: ## Run only the web dev server (proxies API calls to the API)
	@$(WITH_ENV) $(WEB) dev

build: ## Production build: web app + optimised server binary
	@$(WEB) build
	@$(CARGO) build --release --locked -p charsheet-server

run: build db-up ## Run the production build locally (Rust serves the app on BIND)
	@$(WITH_ENV) ./target/release/charsheet-server

##@ Database

db-up: ## Start the dev and test databases (waits until healthy)
	@$(COMPOSE) up -d --wait db db-test

db-test-up:
	@$(COMPOSE) up -d --wait db-test

db-psql: db-up ## Open psql on the dev database
	@$(COMPOSE) exec db psql -U charsheet -d charsheet

db-logs: ## Follow database logs
	@$(COMPOSE) logs -f db db-test

db-reset: ## Delete ALL local dev data and start fresh (asks first; FORCE=1 skips)
	@if [[ -z "$(FORCE)" ]]; then \
		read -r -p "Delete all local database data for this project? [y/N] " answer; \
		[[ "$$answer" == [yY]* ]] || { echo "Cancelled."; exit 1; }; \
	fi
	@$(COMPOSE) down --volumes --remove-orphans
	@$(MAKE) db-up

##@ Test

test: test-rust test-web ## Fast suites: Rust unit + integration, web unit + component

test-rust: db-test-up ## Rust tests (against the in-memory test database)
	@$(WITH_ENV) bash -c 'DATABASE_URL="$$TEST_DATABASE_URL" $(CARGO) test --locked $(ARGS)'

test-web: ## Web unit and component tests (component tests run in Chromium)
	@$(WEB) test $(ARGS)

coverage: coverage-rust coverage-web ## Both coverage gates (100% required)

coverage-rust: db-test-up ## Rust coverage: 100% lines and functions (docs/DECISIONS.md D12)
	@$(WITH_ENV) bash -c 'DATABASE_URL="$$TEST_DATABASE_URL" $(CARGO) llvm-cov --locked \
		--ignore-filename-regex "src/main\.rs$$" \
		--fail-under-lines 100 --fail-under-functions 100 --show-missing-lines $(ARGS)'

coverage-web: ## Web coverage: 100% of src/lib (docs/DECISIONS.md D17)
	@$(WEB) coverage $(ARGS)

e2e: db-test-up ## Browser tests against the real built app (ARGS="--ui" for the UI)
	@$(WITH_ENV) ./scripts/e2e.sh $(ARGS)

##@ Quality

lint: fmt-check clippy web-lint web-check ## All linters and type checks (no changes made)

fmt: ## Format everything in place
	@$(CARGO) fmt --all
	@$(WEB) format

fmt-check:
	@$(CARGO) fmt --all -- --check

clippy:
	@$(CARGO) clippy --all-targets --locked -- -D warnings

web-lint:
	@$(WEB) lint

web-check:
	@$(WEB) check

audit: ## Supply chain: known vulnerabilities, licenses, sources
	@$(CARGO) deny check
	@pnpm audit

GITLEAKS := docker run --rm -v "$(CURDIR):/repo:ro" -e GIT_CONFIG_COUNT=1 \
	-e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0='*' ghcr.io/gitleaks/gitleaks:v8.30.0

secrets: ## Secret scan of the whole git history, exactly as CI runs it
	@$(GITLEAKS) git /repo --config /repo/.gitleaks.toml \
		--gitleaks-ignore-path /repo/.gitleaksignore --redact --no-banner

check: lint secrets audit coverage e2e image-smoke ## Everything CI runs, same order. Run before saying "done".

ci: check

##@ Release

RELEASE ?= local

image: ## Build the production image (pfchar:local), as CI does
	@docker build --platform linux/amd64 --build-arg RELEASE=$(RELEASE) -t pfchar:local .

image-smoke: image db-test-up ## Build the image, run it against the test DB, smoke-test it, remove it
	@$(WITH_ENV) scripts/smoke-image.sh pfchar:local $(RELEASE)

##@ Mutation testing (local only, slow: run every week or two, never in CI)

MUTANTS_JOBS ?= 2

mutants: mutants-rust mutants-web ## Both halves. Survivors = bugs your tests would miss

mutants-rust: db-test-up ## Rust (cargo-mutants) -> mutants.out/. FILE=backend/src/x.rs to focus
	@command -v cargo-mutants >/dev/null || { echo "cargo-mutants missing: run 'make setup'"; exit 1; }
	@$(WITH_ENV) bash -c 'DATABASE_URL="$$TEST_DATABASE_URL" $(CARGO) mutants \
		--jobs $(MUTANTS_JOBS) $(if $(FILE),--file $(FILE)) $(ARGS)'

mutants-web: ## TypeScript (Stryker) -> web/reports/mutation/index.html
	@pnpm --dir web exec stryker run $(ARGS)

##@ Utilities

hash-password: ## Hash a password for CHARSHEET_BOOTSTRAP_PASSWORD_HASH (prompts, no echo)
	@read -r -s -p "Password (12+ characters): " pw; echo >&2; \
		printf '%s' "$$pw" | CHARSHEET_NO_DOTENV=1 $(CARGO) run -q -p charsheet-server -- hash-password

##@ Cleanup (only ever touches this project)

down: ## Stop this project's containers (data is kept)
	@$(COMPOSE) down --remove-orphans

clean: ## Remove build outputs and test reports
	@$(CARGO) clean
	@rm -rf web/build web/.svelte-kit web/coverage web/test-results web/playwright-report web/blob-report lcov.info \
		mutants.out mutants.out.old web/reports web/.stryker-tmp

distclean: ## clean + delete containers, volumes and node_modules (asks first; FORCE=1 skips)
	@if [[ -z "$(FORCE)" ]]; then \
		read -r -p "Delete local DB data, build outputs and node_modules? [y/N] " answer; \
		[[ "$$answer" == [yY]* ]] || { echo "Cancelled."; exit 1; }; \
	fi
	@$(COMPOSE) down --volumes --remove-orphans
	@$(MAKE) clean
	@rm -rf node_modules web/node_modules
