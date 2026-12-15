# Survey of upstream and its forks (2026-12-14)

Upstream: `Mottokrosh/Sheet`, with 48 stars, 32 forks and 47 open issues. Last push 2026-09-07.

## Forks

None is maintained or worth switching to. Of the 32 forks, only 4 have commits
that upstream doesn't (one, `crossonrose`, returns 404):

| Fork | Ahead / behind | What it is | Useful? |
|---|---|---|---|
| tynatsuhara | 11 / 85 (2018) | Turned into an **offline Electron desktop app**: removed login and Mongo, saved to AppData, made sharing view-only | Idea only. Shows people want a local/offline mode. |
| aurora-the-dragon | 1 / 3 (2026-07, "Test") | Rewrote the Angular **HTTP interceptor**: only 401 triggers re-login, a 401 tries a silent Google token refresh and replays the request once, and other errors pass through | **Yes, as a reference.** Same diagnosis as our review §2.1/§2.3. We solve it server-side instead, with sliding sessions (D11). |
| philipp01wagner | 1 / 40 | `package-lock.json` only | No |
| androyd09 | 1 / 85 | Initial-commit noise | No |
| krab7191/Pathfinder-Sheet | 0 / 0 | Probably our fork | — |

## Upstream branches

- 18 `dependabot/*` and 10 `snyk-fix-*` branches: dependency bumps for the old
  Node stack. The rewrite makes them irrelevant (D4).
- `change-ownership-script` (2026-05-11, unmerged): a 64-line script that
  reassigns characters from one user id to another. This is how the maintainer
  recovers users who lost their accounts. It confirms that **character ownership
  is tied to provider user ids**, which is why "lost my characters" keeps coming
  up.

## Open upstream issues: what users actually hit

Reliability and auth (the rewrite must not repeat these):
- **#134 (opened 2026-12-14, today):** login "takes a long time… ends up back at the
  login screen", for both GitHub and Google. This is the same outage we saw: DB
  timeout plus the redirect-on-any-error interceptor (review §1, §2.3).
- #132, #129, #123, #86, #75: "won't log in" / "no characters". These are lost
  identity mappings or the same timeouts.
- **#122 "Wiped sheets"**: sheets appear gone (they came back later). This is the
  same symptom, shown as data loss.
- **#70 "Stay logged in"**: logged out mid-session every ~hour (worse on iPad
  Safari). Fixed by our sliding 30-day sessions (D11).
- **#121 delete confirmation does nothing**: Cancel still deletes. Our delete
  must have a confirm that actually works, plus an undo or a soft-delete.

Feature requests worth putting on our backlog:
- #131 (homebrew-heavy user): power/mana point tracker, add/remove skills,
  add/remove ability scores, an editable conditions tracker, editable Senses and
  Movement lists, templates and bloodlines.
- #104: a textbox for Senses.
- #72: **print view** without the bottom bar covering content (print CSS).
- #63: import a character. We need JSON import anyway (D9).
- #57: custom characters / homebrew.
- Offline/local mode (tynatsuhara fork). Maybe later, as a PWA.

## Takeaways for the rewrite

1. Don't tie characters to third-party login ids. Our own `users` table plus
   a username/password avoids the "provider changed my id" class of bug.
2. Never treat a server error as a logout. Show "not saved, retrying".
3. Deleting needs a real confirmation and a recovery path.
4. Homebrew flexibility (custom skills, resources and lists) is the most-requested
   feature area, so the character model should allow user-defined entries
   rather than a fixed schema.
5. A print stylesheet is cheap and asked for.
