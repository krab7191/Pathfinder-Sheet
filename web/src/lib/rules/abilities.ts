/**
 * Ability scores and modifiers (RTM RULES-3). Open Game Content; sources:
 *  - Modifier table: Core Rulebook pg. 17, "Ability Modifiers and Bonus Spells"
 *    (score 1 → –5, 10–11 → +0, 12–13 → +1, 18–19 → +4).
 *  - Damage, penalties, drain: Core Rulebook pg. 555,
 *    https://aonprd.com/Rules.aspx?Name=Ability%20Score%20Damage,%20Penalty,%20and%20Drain&Category=Special%20Abilities
 */
import { combine, type Applied, type Ignored } from './stacking';
import { RACES } from './races';
import { ABILITY_NAMES, LEVEL_UP_LEVELS, type Ability, type Sheet } from './sheet';
import { AGE_CATEGORY_NAMES, ageCategory, agingAdjustment } from './vitals';
import { RULES, type RuleText } from './text';

export const ABILITY_RULES_URL =
	'https://aonprd.com/Rules.aspx?Name=Ability%20Score%20Damage,%20Penalty,%20and%20Drain&Category=Special%20Abilities';

/** One line in a number's breakdown. */
export type Part = {
	label: string;
	value: number;
	applied: boolean;
	/** Why it doesn't count, when it doesn't. */
	reason?: string;
};

/** A calculated number and how it was reached. */
export type Derived = { value: number; parts: Part[] };

/**
 * Base scores come from character creation (Core Rulebook pg. 15): rolling gives
 * 3–18, point buy 7–18, and "Racial modifiers ... are applied after the scores
 * are generated." Level-up increases and items are added on top, not here.
 */
export const BASE_MIN = 3;
export const BASE_MAX = 18;

export function baseInRange(base: number): boolean {
	return base >= BASE_MIN && base <= BASE_MAX;
}

/** Core Rulebook table: every 2 points above 10 is +1, every 2 below is –1. */
export function abilityModifier(score: number): number {
	return Math.floor((score - 10) / 2);
}

export type AbilityState =
	| 'normal'
	/** "immediately fall unconscious until the damage is less than your ability score" */
	| 'unconscious'
	/** Constitution damage ≥ Constitution score: "you die". */
	| 'dead';

export type AbilityResult = {
	ability: Ability;
	/** `null` until the player enters a base score. */
	score: Derived | null;
	/** The modifier every check and statistic uses (after damage and penalties). */
	modifier: Derived | null;
	state: AbilityState;
};

const fromStacking = (p: Applied | Ignored): Part =>
	p.applied
		? { label: `${p.source} (${p.type})`, value: p.value, applied: true }
		: { label: `${p.source} (${p.type})`, value: p.value, applied: false, reason: p.reason };

/** Racial adjustment for this ability, if the sheet's race gives one. */
function racial(sheet: Sheet, ability: Ability): Part | null {
	if (!sheet.race) return null;
	const race = RACES[sheet.race];
	const fixed = (race.abilities as Partial<Record<Ability, number>>)[ability];
	if (fixed) return { label: `${race.name} racial trait`, value: fixed, applied: true };
	if (race.chooseOneAbility && sheet.raceAbility === ability)
		return { label: `${race.name}: +2 to one ability score`, value: 2, applied: true };
	return null;
}

const ordinal = (n: number) => `${n}th`;

const sum = (parts: Part[]) => parts.filter((p) => p.applied).reduce((t, p) => t + p.value, 0);

/**
 * Table 7-2 (Core Rulebook pg. 168): physical scores fall and mental scores rise
 * with age, cumulatively, but aging never takes a score below 1.
 */
function agingPart(sheet: Sheet, ability: Ability, before: number): Part | null {
	const { age } = sheet.identity;
	if (!sheet.race || age === null) return null;
	const category = ageCategory(sheet.race, age);
	const change = agingAdjustment(category, ability);
	if (change === 0) return null;
	const value = Math.max(change, Math.min(0, 1 - before));
	return { label: `${AGE_CATEGORY_NAMES[category]} (age ${age})`, value, applied: true };
}

export function deriveAbility(sheet: Sheet, ability: Ability): AbilityResult {
	const input = sheet.abilities[ability];
	if (input.base === null) return { ability, score: null, modifier: null, state: 'normal' };

	const parts: Part[] = [{ label: 'Base score', value: input.base, applied: true }];
	const race = racial(sheet, ability);
	if (race) parts.push(race);
	// Only increases the character has reached count (one per 4 levels).
	const levels = LEVEL_UP_LEVELS.filter(
		(l, i) => sheet.levelUps[i] === ability && l <= sheet.levels.length
	);
	if (levels.length > 0)
		parts.push({
			label: `Level-up ${levels.length > 1 ? 'increases' : 'increase'} (${levels.map(ordinal).join(', ')} level)`,
			value: levels.length,
			applied: true
		});
	const effects = combine(
		sheet.effects
			.filter((e) => e.active)
			.flatMap((e) =>
				e.modifiers
					.filter((m) => m.target === `ability.${ability}`)
					.map((m) => ({ value: m.value, type: m.type, source: e.name || 'Unnamed effect' }))
			)
	);
	parts.push(...effects.parts.map(fromStacking));
	const aging = agingPart(sheet, ability, sum(parts));
	if (aging) parts.push(aging);
	// Drain "actually reduces the relevant ability score".
	if (input.drain) parts.push({ label: 'Ability drain', value: -input.drain, applied: true });
	const scoreValue = sum(parts);
	const score: Derived = { value: scoreValue, parts };

	// Damage "does not actually reduce an ability"; "For every 2 points of damage
	// you take to a single ability, apply a –1 penalty". Temporary penalties
	// "function just like ability damage", so the points are counted together.
	const modParts: Part[] = [
		{
			label: `${ABILITY_NAMES[ability]} ${scoreValue}`,
			value: abilityModifier(scoreValue),
			applied: true
		}
	];
	// "Penalties cannot decrease your ability score to less than 1."
	const penalty = Math.min(input.penalty, Math.max(0, scoreValue - 1 - input.damage));
	const lost = input.damage + penalty;
	if (lost >= 2) {
		const label =
			input.damage && penalty
				? `${input.damage} damage + ${penalty} penalty`
				: input.damage
					? `${input.damage} ability damage`
					: `${penalty} ability penalty`;
		modParts.push({ label, value: -Math.floor(lost / 2), applied: true });
	}
	const modifier: Derived = {
		value: modParts.reduce((sum, p) => sum + p.value, 0),
		parts: modParts
	};

	// Only damage (not penalties: they "cannot cause you to fall unconscious or die").
	let state: AbilityState = 'normal';
	if (input.damage > 0 && input.damage >= scoreValue)
		state = ability === 'con' ? 'dead' : 'unconscious';
	return { ability, score, modifier, state };
}

/**
 * The rules behind an ability score, in the order they apply: only those that
 * actually changed it, so the explanation stays short.
 */
export function scoreRules(sheet: Sheet, ability: Ability): RuleText[] {
	const rules: RuleText[] = [RULES.generation];
	if (LEVEL_UP_LEVELS.some((l, i) => sheet.levelUps[i] === ability && l <= sheet.levels.length))
		rules.push(RULES.levelUp);
	const affects = sheet.effects.some(
		(e) => e.active && e.modifiers.some((m) => m.target === `ability.${ability}`)
	);
	if (affects) rules.push(RULES.stacking);
	if (agingPart(sheet, ability, BASE_MAX)) rules.push(RULES.aging);
	if (sheet.abilities[ability].drain) rules.push(RULES.abilityDamage);
	return rules;
}

export function deriveAbilities(sheet: Sheet): Record<Ability, AbilityResult> {
	return {
		str: deriveAbility(sheet, 'str'),
		dex: deriveAbility(sheet, 'dex'),
		con: deriveAbility(sheet, 'con'),
		int: deriveAbility(sheet, 'int'),
		wis: deriveAbility(sheet, 'wis'),
		cha: deriveAbility(sheet, 'cha')
	};
}

/** "+2", "0", "–1": how modifiers are written in the books. */
export function signed(n: number): string {
	return n > 0 ? `+${n}` : n < 0 ? `–${-n}` : '0';
}
