# charsheet

A Pathfinder 1e character sheet that runs in the browser.

This is a fork of [Mottokrosh/Sheet](https://github.com/Mottokrosh/Sheet), rebuilt
from scratch. The original is no longer maintained and its database has been
down, so this version is being rewritten to be reliable and private.

**Live site:** https://pfchar.onrender.com (private; it may take a minute to wake up).
**Want to try it?** It's invite-only while it's being tested. Ask
[@krab7191](https://github.com/krab7191) for a login.

## Status

Early. Signing in works; character sheets are being built now.
[docs/RTM.md](docs/RTM.md) tracks what's done and what's next.

## How it differs from the original

- Plain username and password sign-in that works with password managers. No Google account needed.
- Your characters are yours: nobody else can see or edit them.
- Rust server, Svelte front end, Postgres.
- Every change is tested before it ships, including in a real browser.

## Running it locally

You need Docker, [rustup](https://rustup.rs), Node 24+ and pnpm.

```sh
make setup   # once
make dev     # http://localhost:5173, sign in as dev / charsheet-dev
```

`make help` lists every command. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## License

MIT, like the original. The original code is in [`legacy/`](legacy/) for reference.
