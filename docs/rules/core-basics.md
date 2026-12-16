# Core basics (checked 2026-12-15)

## Ability modifiers — Core Rulebook pg. 17
Modifier = floor((score − 10) / 2). Verbatim: "Each ability, after changes made
because of race, has a modifier ranging from –5 to +5." / "A positive modifier is
called a bonus, and a negative modifier is called a penalty."
Bonus spells (not yet coded): for spell level L ≥ 1 and casting modifier m,
bonus = m ≥ L ? floor((m − L) / 4) + 1 : 0.
Source: https://www.d20pfsrd.com/basics-ability-scores/ability-scores/

## Ability damage, penalty, drain — Core Rulebook pg. 555
https://aonprd.com/Rules.aspx?Name=Ability%20Score%20Damage,%20Penalty,%20and%20Drain&Category=Special%20Abilities
- Damage "…does not actually reduce an ability…" (verbatim fragment); –1 to
  related checks/stats per 2 points. Damage ≥ score: unconscious; Constitution: dead.
- Penalties work like damage, but "cannot decrease your ability score to less
  than 1" (verbatim) and can't knock out or kill.
- Drain "…actually reduces the relevant ability score…" (verbatim fragment).

## Stacking — Core Rulebook, Glossary: Bonus
https://www.d20pfsrd.com/basics-ability-scores/glossary/
- Verbatim: "…bonuses of the same type are not cumulative (do not "stack")—only
  the greater bonus granted applies." / "Bonuses without a type always stack,
  unless they are from the same source."
- Dodge, circumstance, racial and untyped bonuses stack; same source counts once;
  penalties stack.

## Core races — Core Rulebook pg. 21–27 (https://aonprd.com/RacesDisplay.aspx?ItemName=<Race>)
| Race | Abilities | Size | Speed | Languages |
|---|---|---|---|---|
| Dwarf | +2 Con, +2 Wis, −2 Cha | Medium | 20, never modified by armor or encumbrance | Common, Dwarven |
| Elf | +2 Dex, +2 Int, −2 Con | Medium | 30 | Common, Elven |
| Gnome | +2 Con, +2 Cha, −2 Str | Small | 20 | Common, Gnome, Sylvan |
| Half-elf | +2 to one ability | Medium | 30 | Common, Elven |
| Half-orc | +2 to one ability | Medium | 30 | Common, Orc |
| Halfling | +2 Dex, +2 Cha, −2 Str | Small | 20 | Common, Halfling |
| Human | +2 to one ability | Medium | 30 | Common (+ ethnic language: Product Identity, not shown) |
