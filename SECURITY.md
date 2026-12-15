# Security policy

## Reporting a vulnerability

Please **don't open a public issue**. Report it privately through GitHub's
[private vulnerability reporting](../../security/advisories/new) (Security tab →
"Report a vulnerability"). Include steps to reproduce and the impact you expect.

You'll get an acknowledgement as soon as possible. Fixes for confirmed issues
are prioritised over feature work.

## Scope

- This repository's code: `backend/`, `web/`, `scripts/`, CI configuration.
- Not in scope: the upstream app in `legacy/` (unmaintained and not deployed; its
  known issues are documented in [docs/upstream-review.md](docs/upstream-review.md)),
  and the upstream site charactersheet.co.uk (report those to its maintainer).

## What we already do

Documented in [docs/DECISIONS.md](docs/DECISIONS.md) (D3, D11, D14, D16, D19) and
tracked in [docs/RTM.md](docs/RTM.md) (`AUTH-*`, `SEC-*`): argon2id passwords,
hashed server-side session tokens in hardened cookies, CSRF origin checks,
no open redirects, generic error responses, dependency and license gates,
full-history secret scanning, SHA-pinned CI actions.
