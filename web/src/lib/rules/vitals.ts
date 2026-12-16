/**
 * Alignment, age, height and weight (RTM RULES-15). Open Game Content from the
 * Core Rulebook, checked against Archives of Nethys:
 *  - Alignments: pg. 166, https://aonprd.com/Rules.aspx?Name=Alignment&Category=Description
 *  - Table 7-1 Random Starting Ages, Table 7-2 Aging Effects: pg. 168,
 *    https://aonprd.com/Rules.aspx?Name=Age&Category=Vital%20Statistics
 *  - Table 7-3 Random Height and Weight: pg. 169, https://aonprd.com/Rules.aspx?ID=117
 */
import type { RaceId } from './races';
import type { Ability } from './sheet';

export const ALIGNMENT_URL = 'https://aonprd.com/Rules.aspx?Name=Alignment&Category=Description';
export const AGE_URL = 'https://aonprd.com/Rules.aspx?Name=Age&Category=Vital%20Statistics';
export const HEIGHT_URL = 'https://aonprd.com/Rules.aspx?ID=117';

/** The nine alignments, named as in the Core Rulebook (pg. 166). */
export const ALIGNMENTS = {
	lg: 'Lawful Good',
	ng: 'Neutral Good',
	cg: 'Chaotic Good',
	ln: 'Lawful Neutral',
	n: 'Neutral',
	cn: 'Chaotic Neutral',
	le: 'Lawful Evil',
	ne: 'Neutral Evil',
	ce: 'Chaotic Evil'
} as const;
export type AlignmentId = keyof typeof ALIGNMENTS;

export function isAlignmentId(x: unknown): x is AlignmentId {
	return typeof x === 'string' && Object.hasOwn(ALIGNMENTS, x);
}

/**
 * Read an alignment someone typed: an id, the full name in any case, the common
 * two-letter shorthand ("CN"), or "true neutral" (the book's other name for Neutral).
 */
export function alignmentFromText(x: unknown): AlignmentId | null {
	if (typeof x !== 'string') return null;
	const t = x.trim().toLowerCase().replace(/\s+/g, ' ');
	if (t === 'true neutral' || t === 'tn' || t === 'nn') return 'n';
	if (isAlignmentId(t)) return t;
	const named = (Object.keys(ALIGNMENTS) as AlignmentId[]).find(
		(id) => ALIGNMENTS[id].toLowerCase() === t
	);
	return named ?? null;
}

// ---- Age (Tables 7-1 and 7-2) -------------------------------------------------

type Dice = { count: number; sides: number };

export type AgeTable = {
	adulthood: number;
	middle: number;
	old: number;
	venerable: number;
	/** Maximum age is venerable + this roll, secretly made by the GM. */
	maxRoll: Dice;
};

const d = (count: number, sides: number): Dice => ({ count, sides });

export const AGES: Record<RaceId, AgeTable> = {
	human: { adulthood: 15, middle: 35, old: 53, venerable: 70, maxRoll: d(2, 20) },
	dwarf: { adulthood: 40, middle: 125, old: 188, venerable: 250, maxRoll: d(2, 100) },
	elf: { adulthood: 110, middle: 175, old: 263, venerable: 350, maxRoll: d(4, 100) },
	gnome: { adulthood: 40, middle: 100, old: 150, venerable: 200, maxRoll: d(3, 100) },
	'half-elf': { adulthood: 20, middle: 62, old: 93, venerable: 125, maxRoll: d(3, 20) },
	'half-orc': { adulthood: 14, middle: 30, old: 45, venerable: 60, maxRoll: d(2, 10) },
	halfling: { adulthood: 20, middle: 50, old: 75, venerable: 100, maxRoll: d(5, 20) }
};

export type AgeCategory = 'young' | 'adult' | 'middle' | 'old' | 'venerable';

export function ageCategory(race: RaceId, age: number): AgeCategory {
	const t = AGES[race];
	if (age >= t.venerable) return 'venerable';
	if (age >= t.old) return 'old';
	if (age >= t.middle) return 'middle';
	if (age >= t.adulthood) return 'adult';
	return 'young';
}

export const AGE_CATEGORY_NAMES: Record<AgeCategory, string> = {
	young: 'Not yet adult',
	adult: 'Adult',
	middle: 'Middle age',
	old: 'Old',
	venerable: 'Venerable'
};

const PHYSICAL: readonly Ability[] = ['str', 'dex', 'con'];

/**
 * Table 7-2: middle age –1 physical / +1 mental, old –2 / +1, venerable –3 / +1,
 * and "The effects of each aging step are cumulative."
 */
export function agingAdjustment(category: AgeCategory, ability: Ability): number {
	const steps = { young: 0, adult: 0, middle: 1, old: 2, venerable: 3 }[category];
	if (PHYSICAL.includes(ability)) return 0 - [0, 1, 3, 6][steps];
	return steps;
}

const diceText = (r: Dice) => `${r.count}d${r.sides === 100 ? '%' : r.sides}`;

/** A problem with what the player entered, and the rule it breaks. */
export type Issue = { message: string; source: string; url: string };

export function ageIssue(race: RaceId | null, raceName: string, age: number | null): Issue | null {
	if (race === null || age === null) return null;
	const t = AGES[race];
	const source = 'Core Rulebook pg. 168, Tables 7-1 and 7-2';
	const who = raceName.toLowerCase();
	if (age < t.adulthood)
		return {
			message: `Younger than an adult ${who} (${t.adulthood} years). Starting characters begin at adulthood.`,
			source,
			url: AGE_URL
		};
	const oldest = t.venerable + t.maxRoll.count * t.maxRoll.sides;
	if (age > oldest)
		return {
			message: `Older than any ${who} can live: maximum age is ${t.venerable} + ${diceText(t.maxRoll)} years (at most ${oldest}).`,
			source,
			url: AGE_URL
		};
	return null;
}

// ---- Height and weight (Table 7-3) ---------------------------------------------

export type Sex = 'male' | 'female';

/** One row of Table 7-3. Heights in inches, weights in pounds. */
export type BodyRow = { height: number; weight: number; roll: Dice; perPoint: number };

const row = (ft: number, inches: number, weight: number, sides: number, perPoint: number) => ({
	height: ft * 12 + inches,
	weight,
	roll: d(2, sides),
	perPoint
});

export const BODIES: Record<RaceId, Record<Sex, BodyRow>> = {
	human: { male: row(4, 10, 120, 10, 5), female: row(4, 5, 85, 10, 5) },
	dwarf: { male: row(3, 9, 150, 4, 7), female: row(3, 7, 120, 4, 7) },
	elf: { male: row(5, 4, 100, 8, 3), female: row(5, 4, 90, 6, 3) },
	gnome: { male: row(3, 0, 35, 4, 1), female: row(2, 10, 30, 4, 1) },
	'half-elf': { male: row(5, 2, 110, 8, 5), female: row(5, 0, 90, 8, 5) },
	'half-orc': { male: row(4, 10, 150, 12, 7), female: row(4, 5, 110, 12, 7) },
	halfling: { male: row(2, 8, 30, 4, 1), female: row(2, 6, 25, 4, 1) }
};

export const GENDERS = { male: 'Male', female: 'Female', other: 'Other' } as const;
export type Gender = keyof typeof GENDERS;

/** A gender as someone typed it on an old sheet; null if it isn't clearly one of these. */
export function genderFromText(x: unknown): Gender | null {
	if (typeof x !== 'string') return null;
	const g = x.trim().toLowerCase();
	if (['male', 'm', 'man', 'boy'].includes(g)) return 'male';
	if (['female', 'f', 'woman', 'girl'].includes(g)) return 'female';
	if (['other', 'nonbinary', 'non-binary', 'enby'].includes(g)) return 'other';
	return null;
}

/** The Table 7-3 row a gender picks, if it picks one. */
export function sexFromGender(gender: Gender | null): Sex | null {
	return gender === 'male' || gender === 'female' ? gender : null;
}

export type Range = { min: number; max: number };

/** Table 7-3 range. Without a clear row, the widest range of both rows. */
export function bodyRange(race: RaceId, sex: Sex | null, what: 'height' | 'weight'): Range {
	const rows = sex ? [BODIES[race][sex]] : [BODIES[race].male, BODIES[race].female];
	const span = (r: BodyRow) => {
		const per = what === 'height' ? 1 : r.perPoint;
		return { min: r[what] + r.roll.count * per, max: r[what] + r.roll.count * r.roll.sides * per };
	};
	const spans = rows.map(span);
	return {
		min: Math.min(...spans.map((s) => s.min)),
		max: Math.max(...spans.map((s) => s.max))
	};
}

/** 5 ft. 10 in., as the book writes heights. */
export function feetAndInches(inches: number): string {
	return `${Math.floor(inches / 12)} ft. ${inches % 12} in.`;
}

export function bodyIssue(
	race: RaceId | null,
	raceName: string,
	gender: Gender | null,
	what: 'height' | 'weight',
	value: number | null
): Issue | null {
	if (race === null || value === null) return null;
	const sex = sexFromGender(gender);
	const r = bodyRange(race, sex, what);
	if (value >= r.min && value <= r.max) return null;
	const show = what === 'height' ? feetAndInches : (n: number) => `${n} lbs.`;
	const who = sex ? `${sex} ${raceName.toLowerCase()}` : raceName.toLowerCase();
	return {
		message: `Outside the usual ${what} for a ${who}: ${show(r.min)} to ${show(r.max)}`,
		source: 'Core Rulebook pg. 169, Table 7-3',
		url: HEIGHT_URL
	};
}

/**
 * Roll height and weight the way Table 7-3 says: one roll of the modifier dice,
 * added in inches to base height and, times the multiplier, to base weight.
 */
export function rollBody(
	race: RaceId,
	sex: Sex,
	random: () => number = Math.random
): { height: number; weight: number } {
	const r = BODIES[race][sex];
	let roll = 0;
	for (let i = 0; i < r.roll.count; i++) roll += 1 + Math.floor(random() * r.roll.sides);
	return { height: r.height + roll, weight: r.weight + roll * r.perPoint };
}

// ---- Reading what people typed ---------------------------------------------------

/** Heights as people write them: 5'10", 5 ft. 10 in., 5 ft, 70 in. Inches, or null. */
export function parseHeight(x: unknown): number | null {
	if (typeof x === 'number') return Number.isInteger(x) && x > 0 ? x : null;
	if (typeof x !== 'string') return null;
	const t = x.trim().toLowerCase();
	const ftIn = /^(\d+)\s*(?:'|ft\.?|feet|foot)\s*(?:(\d+)\s*(?:"|''|in\.?|inches)?)?$/.exec(t);
	if (ftIn) {
		const inches = Number(ftIn[1]) * 12 + Number(ftIn[2] ?? 0);
		return inches > 0 && Number(ftIn[2] ?? 0) < 12 ? inches : null;
	}
	const inOnly = /^(\d+)\s*(?:"|in\.?|inches)$/.exec(t);
	return inOnly && Number(inOnly[1]) > 0 ? Number(inOnly[1]) : null;
}

/** Weights: 180, "180 lbs.", "180 pounds". Pounds, or null. */
export function parseWeight(x: unknown): number | null {
	if (typeof x === 'number') return Number.isInteger(x) && x > 0 ? x : null;
	if (typeof x !== 'string') return null;
	const m = /^(\d+)\s*(?:lbs?\.?|pounds?)?$/.exec(x.trim().toLowerCase());
	return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** Ages: 23, "23", "23 years". Whole years, or null. */
export function parseAge(x: unknown): number | null {
	if (typeof x === 'number') return Number.isInteger(x) && x >= 0 ? x : null;
	if (typeof x !== 'string') return null;
	const m = /^(\d+)\s*(?:years?|yrs?\.?)?(?:\s*old)?$/.exec(x.trim().toLowerCase());
	return m ? Number(m[1]) : null;
}
