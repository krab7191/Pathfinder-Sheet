## What and why

<!-- What does this change, and why? Link the RTM rows (e.g. AUTH-11) and any issue. -->

## How it's verified

<!-- Tests added or changed. For UI changes, which e2e/accessibility checks cover it. -->

## Checklist

- [ ] `make check` passes locally
- [ ] Tests cover the change (coverage gates stay at 100%)
- [ ] [docs/RTM.md](../docs/RTM.md) updated for any requirement this adds, completes or changes
- [ ] New significant decision? Added to [docs/DECISIONS.md](../docs/DECISIONS.md)
- [ ] No real character data, `.env.local` contents or secrets
- [ ] User-facing change works with keyboard only, and new screens call `expectAccessible`
