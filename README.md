# charsheet

> Working name (see [D7](docs/DECISIONS.md)). A private, self-hosted character
> sheet for the Pathfinder RPG. It's a rewrite of
> [Mottokrosh/Sheet](https://github.com/Mottokrosh/Sheet) (MIT) with a Rust API,
> a Svelte front end and Postgres.

## Quick start

You need **Docker**, **[rustup](https://rustup.rs)**, **Node 24+** and **pnpm**.
Linux, macOS and WSL2 are supported.

```sh
make setup   # one-time: tools, dependencies, browsers, databases, git hooks
make dev     # http://localhost:5173  →  sign in as  dev / charsheet-dev
```

Something wrong? `make doctor` checks your environment and tells you how to fix it.
`make help` lists every command.

## Everyday commands

| Command | What it does |
|---|---|
| `make dev` | API (auto-restart) + web (hot reload) |
| `make test` | Fast tests: Rust unit + integration, web unit + component |
| `make check` | Everything CI runs: lint, 100% coverage gates, e2e, audit |
| `make fmt` | Format all code |
| `make down` | Stop this project's containers (data kept) |

## Documentation

| | |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to work on this: layout, workflow, testing, troubleshooting |
| [docs/RTM.md](docs/RTM.md) | Requirements, status, how each is verified, issue log, what's next |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Every significant decision and why |
| [docs/upstream-review.md](docs/upstream-review.md) | Review of the original app that started this |
| [docs/forks-survey.md](docs/forks-survey.md) | Upstream forks, issues and feature ideas |
| [SECURITY.md](SECURITY.md) | Reporting vulnerabilities |

## License

MIT. See [LICENSE](LICENSE). Based on Mottokrosh's original Sheet. The
original code is kept in [`legacy/`](legacy/) for reference until the rewrite
replaces it.
