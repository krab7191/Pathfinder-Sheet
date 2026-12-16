/**
 * How bonuses and penalties combine (docs/DECISIONS.md D27, RTM RULES-2).
 *
 * Core Rulebook, Glossary, "Bonus" (OGL):
 *  - "bonuses of the same type are not cumulative (do not "stack")—only the
 *    greater bonus granted applies."
 *  - "Bonuses without a type always stack, unless they are from the same source."
 *  - The exceptions to "same type doesn't stack" are dodge bonuses, most
 *    circumstance bonuses ("unless they arise from essentially the same
 *    source") and racial bonuses.
 * Core Rulebook, Glossary, "Stacking": most penalties stack (their values add).
 *
 * Same-source rule, applied to everything: an effect counted twice (the same
 * spell cast twice, the same item listed twice) only counts once, its best.
 */

export const BONUS_TYPES = [
	'alchemical',
	'armor',
	'circumstance',
	'competence',
	'deflection',
	'dodge',
	'enhancement',
	'inherent',
	'insight',
	'luck',
	'morale',
	'natural armor',
	'profane',
	'racial',
	'resistance',
	'sacred',
	'shield',
	'size',
	'trait',
	'untyped'
] as const;

export type BonusType = (typeof BONUS_TYPES)[number];

/** Types whose bonuses add up (from different sources). Every other type: highest only. */
const STACKING_TYPES: ReadonlySet<BonusType> = new Set([
	'dodge',
	'circumstance',
	'racial',
	'untyped'
]);

export function stacks(type: BonusType): boolean {
	return STACKING_TYPES.has(type);
}

/** One contribution to a number, as the breakdown shows it. */
export type Modifier = {
	value: number;
	type: BonusType;
	/** What grants it ("Bull's Strength", "Belt of giant strength +2"). Same source = counted once. */
	source: string;
};

export type Applied = Modifier & { applied: true };
export type Ignored = Modifier & { applied: false; reason: string };

export type Combined = {
	total: number;
	/** Every input, in the order given, marked applied or not (with the reason). */
	parts: (Applied | Ignored)[];
};

const sameSource = 'Same source as a bigger one: an effect only counts once.';
const sameType = (type: BonusType) => `Doesn't stack: only the highest ${type} bonus applies.`;

/** Combine modifiers per the stacking rules. Zero-value modifiers are applied but change nothing. */
export function combine(modifiers: readonly Modifier[]): Combined {
	const winners = new Set<number>();
	const reasons = new Map<number, string>();

	// 1. Same source and same sign: only the strongest one counts.
	const bySource = new Map<string, number>();
	modifiers.forEach((m, i) => {
		const key = `${m.value < 0 ? '-' : '+'}|${m.type}|${m.source}`;
		const best = bySource.get(key);
		if (best === undefined || Math.abs(m.value) > Math.abs(modifiers[best].value)) {
			if (best !== undefined) reasons.set(best, sameSource);
			bySource.set(key, i);
		} else {
			reasons.set(i, sameSource);
		}
	});

	// 2. Bonuses of a non-stacking type: only the highest. Penalties all stack.
	const byType = new Map<BonusType, number>();
	for (const i of bySource.values()) {
		const m = modifiers[i];
		if (m.value < 0 || stacks(m.type)) {
			winners.add(i);
			continue;
		}
		const best = byType.get(m.type);
		if (best === undefined || m.value > modifiers[best].value) {
			if (best !== undefined) reasons.set(best, sameType(m.type));
			byType.set(m.type, i);
		} else {
			reasons.set(i, sameType(m.type));
		}
	}
	for (const i of byType.values()) winners.add(i);

	let total = 0;
	const parts = modifiers.map((m, i): Applied | Ignored => {
		if (winners.has(i)) {
			total += m.value;
			return { ...m, applied: true };
		}
		return { ...m, applied: false, reason: reasons.get(i) as string };
	});
	return { total, parts };
}
