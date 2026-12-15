# Robustness / Security Notes — Sheet (charactersheet.co.uk)

Working notes for possible upstream PRs. Not meant to be submitted as-is.
Written 2026-12-14 against `master` @ `cc75f54`.

> ⚠️ Items marked **[SEC]** are exploitable on the live site. Contact the maintainer
> privately (email / GitHub private vulnerability report) before opening a public
> PR or issue that describes them.

---

## 0. Is graphify worth using here?

**No.** First-party code is ~1,000 lines of JS (`server/web.js` is 290 lines, the
Angular app is ~10 small files) plus one large template (`app/views/sheet.html`).
The whole thing fits in one read. A knowledge graph pays off on large, many-module
codebases. Here it would only add setup and noise. `dist/` and `bower_components`
are vendored or built output and would pollute a graph anyway.

---

## 1. Today's 503 on `GET /api/v1/characters`

Observed: `/`, `/pathfinder/` → 200, `/api/v1` → 401 (all fast). So the dyno is up
and Express is serving. Only routes that touch MongoDB fail.

Most likely cause: **Heroku router H12 (30 s request timeout) → 503.**

- `query()` (`server/web.js:134`) creates a **new `MongoClient` and connects on every
  request**. The driver's default `serverSelectionTimeoutMS` is 30 s, which is the
  same as Heroku's router timeout. If the DB is unreachable or slow (Atlas cluster
  paused, connection limit hit, IP allowlist, expired credentials, old mLab-era URI
  `heroku_app22202560_copy`), the router gives up first and returns 503.
- Confirming needs `heroku logs --tail` (look for `H12` / `MongoServerSelectionError`).
  Only the maintainer can do that.

Even when the DB is healthy, connecting per request is slow and can exhaust Atlas
connection limits under load (M0 = 500), which causes intermittent failures.

## 2. Why login "randomly" breaks

1. **Google ID tokens expire after ~1 hour.** The client stores the raw ID token
   in the `sheetuser` cookie with a 30-day max-age (`app/scripts/app.js:96`). The server
   re-verifies that token on every API call (`verifyGoogleUser`). After about 60 minutes
   verification fails and the legacy fallback `req.isAuthenticated()` is false
   for Google users, so the API returns **401, clears the cookie, and you're logged out**,
   often mid-edit.
   - Fix: on first successful verification, create a server session (or sign our own
     long-lived JWT/cookie) instead of re-verifying the Google token every request.
2. **Sessions live in `MemoryStore`** (`server/web.js:95`). Every dyno restart
   (Heroku restarts at least daily, and on every deploy) wipes all sessions. This
   logs out legacy GitHub users even though their cookie still exists client-side.
   - Fix: `connect-mongo` (the Mongo DB already exists) or signed cookie sessions.
3. **The client treats every HTTP error as "go log in"** (`app/scripts/app.js:44-57`).
   A 503, 500 or 404 (for example a bad statblock link) bounces the user to `/login`, so
   outages look like auth problems.
   - Fix: redirect only on `rejection.status === 401`. Show a "server unavailable,
     your changes aren't saved" banner for 5xx.
4. The `user` factory reads the cookie once at bootstrap (`app.js:58`). After the
   server clears the cookie, the in-memory `user` still has an `id`, so route guards
   pass while the API keeps returning 401s.

## 3. Data-loss risks

- **Autosave failures are silent** (`controllers/sheet.js:60-62`). `saveOrUpdateError`
  only resets a flag. The UI stays on "Saving..." and nothing is retried. Combined with
  the redirect-to-login-on-any-error interceptor, any edits made after the token expires
  are lost.
  - Fix: show "Save failed — retrying", retry with backoff, and add a
    `beforeunload` warning while the form is dirty. Optionally mirror unsaved state
    to `localStorage`.
- Saves are full-document `$set` with last-write-wins. Two tabs open on the same
  character overwrite each other. (Low priority: could compare `modified`.)

## 4. Security **[SEC]**

Ordered by severity:

1. **Unauthenticated delete.** `app.delete('/collections/characters/:id')`
   (`web.js:269`) has no auth and no owner check. Anyone can hard-delete any character
   by ID, and IDs are exposed through shared statblock links. The client never calls this
   route (it soft-deletes via `status: 'deleted'`).
   → **Remove the route.** This is a one-line PR.
2. **Client-controlled Mongo query.** `GET /characters` takes `q` and `f` from the
   query string and rewrites `@$` → `$` (`web.js:164`). Any logged-in user can send
   `q={}` and dump **every user's characters**.
   → Build the filter server-side from the *verified* user id. Ignore `q`, or
   allow only whitelisted fields in `f`.
3. **PUT ownership check is against the request body, not the stored document**
   (`web.js:214-224`). An attacker sets `body.user` to themselves and can overwrite or
   take over anyone's character.
   → Load the existing doc and compare `existing.user.id/provider` against the verified
   identity.
4. **PII stored and served publicly.** `character.user = user` saves the whole cookie
   object, including **email and the Google ID token**, into every character document
   (`sheet.js:23`, `upload.js:40`). `GET /characters/:id` is unauthenticated (by design,
   for statblocks), so anyone with a statblock link gets the owner's email.
   → Store only `{id, provider, displayName}`. Strip `user.email(s)`/`token` in GET
   responses. Run a one-off migration to scrub existing docs.
5. The server logs the full verified ticket, including email, on every API call
   (`web.js:114`). Remove it or log only the `sub`.
6. Hard-coded session secret `'Sho0bd0obe3do0w4h'` (`web.js:98`) → move it to an env var.
7. The legacy auth path trusts the unsigned `sheetuser` cookie for identity in PUT
   (`web.js:214`). Use `req.user` from the session instead.
8. `PATCH /:id/comment`: any logged-in user can replace the whole comments array
   (deleting others' comments). There's no response when `body.user` is missing, so the
   request hangs, and `query()` is called without `next` (`web.js:265`).

## 5. Server error handling

- `query(cb, next)` calls `cb(col, client)` **without `await`** (`web.js:141`). Any
  throw inside the async callbacks (for example GET `/characters`, DELETE) becomes an
  unhandled rejection. The request hangs until the Heroku 30 s timeout (→ 503 again), and
  the Mongo client leaks. On Node ≥15 an unhandled rejection **crashes the process**.
- `JSON.parse(req.query.q)` throws on a missing or invalid param, which returns a 500 with
  a stack trace.
- `new ObjectId(badId)` throws, so malformed IDs give a 500 instead of a 404.
- There's no Express error handler and no health-check endpoint.

**Fix as one small PR:** create a single shared `MongoClient` at startup
(`await client.connect()` once, reuse `db.collection()`), set
`serverSelectionTimeoutMS: 5000`, wrap handlers in an async-error helper, and add a
final error middleware that returns JSON 500/503. This fixes the hangs, the connection
churn, and most "random" 503s at once.

## 6. Small client bugs (good first PRs, low risk)

- `upload.js:53`: `c.eyes = data.hair` → should be `data.eyes`.
- `upload.js:23`: stray `reader.on` statement. `readAsBinaryString` runs even when
  validation failed. `JSON.parse` is unguarded (bad file → uncaught error, no message).
  `file.type` is often empty on Windows, so valid `.json` files get rejected; also accept
  a `.json` extension.
- `upload.js` copies a hard-coded field list, so new fields are silently dropped
  on import. Copy everything except `_id`/`user`/`comments` instead.
- `main.js:13`: `parseInt(user.id)` on 21-digit Google IDs loses precision
  (see `100912160915137990000` in the failing request). It's harmless but dead for
  Google users. It's only needed for legacy numeric GitHub IDs.
- `ordinal` filter: 3 → "3th", 21 → "21th".
- `range` filter mutates its input array on every digest.

## 7. Tooling / dependencies (big; propose, don't just do)

- `engines.node: ^8.15.0`, `.travis.yml` on Node 10, Express **3** (EOL 2015),
  passport 0.2, Angular 1.2, Grunt 0.4 + Compass (needs Ruby). Heroku no longer
  builds Node 8 on current stacks, so the next deploy may fail to build at all.
  `dist/` is committed and may drift from `app/`.
- README is out of date: it documents `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and
  `MONGOLAB_PAID`, but the code reads `DB_URI` and `NEW_GOOGLE_CLIENT_ID`. The Google
  client ID is also hard-coded client-side (`app.js:63`).
- Tests are empty scaffolds (all assertions commented out). Travis CI is likely dead.
- Suggested order: bump `engines` to Node 20 LTS (check what breaks), replace Travis
  with a tiny GitHub Actions job (`npm ci && node -e "require('./server/web.js')"`
  smoke test). Express 3→4 is a contained change in `web.js` only (cookieParser,
  json, urlencoded and methodOverride become separate packages; `res.send(401)` becomes
  `res.sendStatus(401)`).

---

## Proposed PR sequence (small, independently reviewable)

| # | PR | Size | Notes |
|---|----|------|-------|
| — | Private security report (§4.1–4.4) | — | Before anything public |
| 1 | Remove unauthenticated `DELETE /collections/characters/:id` | 1 hunk | [SEC] |
| 2 | Shared Mongo client + timeouts + async error handling (§5) | ~40 lines | Likely fixes the 503s |
| 3 | Server-side owner filter on GET list; owner check on PUT (§4.2, 4.3) | ~30 lines | [SEC] |
| 4 | Interceptor: only 401 → login; visible save-failed state (§2.3, §3) | ~30 lines | UX / data loss |
| 5 | Persistent sessions; don't re-verify expiring Google token (§2.1, 2.2) | medium | Fixes hourly logout |
| 6 | Stop storing email/token in character docs + scrub (§4.4) | medium | Needs a migration |
| 7 | Upload bugs + ordinal filter (§6) | small | Good warm-up |
| 8 | README env vars | tiny | Good warm-up |
| 9 | Node/Express upgrade + CI (§7) | larger | Discuss first |

## Open questions for the maintainer

- Where does Mongo live now (Atlas tier?), and is the 503 an H12 in the Heroku logs?
- Is GitHub login still meant to work, or is it legacy only?
- Is anyone allowed to comment on anyone's statblock (intended)?
