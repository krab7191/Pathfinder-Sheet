# Verified rules extracts (local cache)

Rules data checked against the official source, saved so it is looked up once,
not on every change. **Read these before fetching anything.** Code in
`web/src/lib/rules/` is built from these files; each extract names its source
page, the book and page it cites, and the date it was checked.

- Source of truth: Archives of Nethys (aonprd.com). d20pfsrd.com only for
  Paizo-published material (docs/DECISIONS.md D27).
- Only Open Game Content goes here: rules text and tables, no Product Identity
  (Golarion names such as deities and places; see D29). OGL notices: /legal.
- Quotes marked "verbatim" are exact; everything else is a faithful summary.
- When a rule is re-checked or corrected, update the file and its date.

| File | Covers | Code |
|---|---|---|
| [core-basics.md](core-basics.md) | Ability modifiers, damage/penalty/drain, bonus stacking, core races | `abilities.ts`, `stacking.ts`, `races.ts`, `text.ts` |
| [vitals.md](vitals.md) | Alignments, ages and aging, height and weight | `vitals.ts` |
| [ability-generation.md](ability-generation.md) | Rolling methods, point buy costs and budgets, base score range | `sheet.ts`, `SheetEditor.svelte` |
| [classes.md](classes.md) | Core classes, BAB, saves, HP, favored class, skill ranks | `classes.ts`, `levels.ts` |
