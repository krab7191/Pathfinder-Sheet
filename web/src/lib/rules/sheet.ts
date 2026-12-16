/**
 * The sheet document: only what the player chooses (D27, RTM RULES-1).
 * Everything the rules determine is computed from this, never stored.
 *
 * `readSheet` accepts anything the server holds (a new sheet, an older version,
 * or an import from the old site) and never drops data: whatever it can't map
 * into inputs is kept under `legacy` and shown to the player (RULES-13).
 */
import { BONUS_TYPES, type BonusType } from './stacking';
import { isRaceId, raceFromText, type RaceId } from './races';
import { isClassId, type ClassId } from './classes';
import {
	alignmentFromText,
	genderFromText,
	isAlignmentId,
	parseAge,
	parseHeight,
	parseWeight,
	type AlignmentId,
	type Gender
} from './vitals';

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];

export const ABILITY_NAMES: Record<Ability, string> = {
	str: 'Strength',
	dex: 'Dexterity',
	con: 'Constitution',
	int: 'Intelligence',
	wis: 'Wisdom',
	cha: 'Charisma'
};

export function isAbility(x: unknown): x is Ability {
	return typeof x === 'string' && (ABILITIES as readonly string[]).includes(x);
}

export type AbilityInput = {
	/** The rolled or bought score, before race. `null` until the player sets it. */
	base: number | null;
	/** Ability damage (points). */
	damage: number;
	/** Temporary ability penalty (points). */
	penalty: number;
	/** Ability drain (points): lowers the score itself. */
	drain: number;
};

/** What an effect can change. Grows with the engine. */
export type Target = `ability.${Ability}`;

export type EffectModifier = { target: Target; type: BonusType; value: number };

/** A spell, item, condition or ruling that changes numbers while active. */
export type Effect = {
	id: string;
	name: string;
	active: boolean;
	modifiers: EffectModifier[];
};

/** Identity details that are free text: nothing in the rules depends on them. */
export const TEXT_FIELDS = ['player', 'deity', 'homeland', 'hair', 'eyes'] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

/** Who the character is. `null` means not set yet. */
export type Identity = Record<TextField, string> & {
	alignment: AlignmentId | null;
	/** Picks the row of the height and weight table (Other: the player chooses when rolling). */
	gender: Gender | null;
	/** Whole years. */
	age: number | null;
	/** Inches. */
	height: number | null;
	/** Pounds. */
	weight: number | null;
};

export type Sheet = {
	schema: 2;
	name: string;
	identity: Identity;
	race: RaceId | null;
	/** For races with "+2 to One Ability Score". */
	raceAbility: Ability | null;
	abilities: Record<Ability, AbilityInput>;
	/**
	 * "a permanent +1 increase to one ability score of your choice" at 4th, 8th,
	 * 12th, 16th and 20th level (Core Rulebook pg. 30, Table 3-1): one slot each.
	 */
	levelUps: (Ability | null)[];
	/** One entry per character level, in the order gained (index 0 is 1st level). */
	levels: Level[];
	/** "Each character begins play with a single favored class of his choosing" (pg. 31). */
	favoredClass: ClassId | null;
	effects: Effect[];
	notes: string;
	/** Fields from an older sheet that don't map onto inputs (yet). Never dropped. */
	legacy: Record<string, unknown>;
};

export const SCHEMA = 2;

/** Character levels run from 1st to 20th (Core Rulebook pg. 30, Table 3-1). */
export const MAX_LEVEL = 20;

export type FavoredBonus = 'hp' | 'skill';

export type Level = {
	class: ClassId | null;
	/** The Hit Die roll for this level. Ignored at 1st level, which takes the maximum. */
	hp: number | null;
	/** Favored class bonus, when this level is in the favored class. */
	favored: FavoredBonus | null;
};

/** The character levels that grant an ability score increase. */
export const LEVEL_UP_LEVELS = [4, 8, 12, 16, 20] as const;

export function blankAbility(): AbilityInput {
	return { base: null, damage: 0, penalty: 0, drain: 0 };
}

export function blankIdentity(): Identity {
	return {
		player: '',
		deity: '',
		homeland: '',
		hair: '',
		eyes: '',
		alignment: null,
		gender: null,
		age: null,
		height: null,
		weight: null
	};
}

export function blankSheet(): Sheet {
	return {
		schema: SCHEMA,
		name: '',
		identity: blankIdentity(),
		race: null,
		raceAbility: null,
		abilities: Object.fromEntries(ABILITIES.map((a) => [a, blankAbility()])) as Sheet['abilities'],
		levelUps: LEVEL_UP_LEVELS.map(() => null),
		levels: [],
		favoredClass: null,
		effects: [],
		notes: '',
		legacy: {}
	};
}

// ---- Reading stored data ---------------------------------------------------

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

const text = (x: unknown): string =>
	typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '';

/** A whole number from a number or numeric text ("14", " 8 "); otherwise null. */
export function wholeNumber(x: unknown): number | null {
	const n = typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN;
	return Number.isInteger(n) ? n : null;
}

const points = (x: unknown) => Math.max(0, wholeNumber(x) ?? 0);

const READERS = {
	alignment: (x: unknown) => (isAlignmentId(x) ? x : alignmentFromText(x)),
	gender: genderFromText,
	age: parseAge,
	height: parseHeight,
	weight: parseWeight
} as const;
type CheckedField = keyof typeof READERS;
const CHECKED_FIELDS = Object.keys(READERS) as CheckedField[];

/**
 * Identity from any source. A value that can't be read (an age of "ancient",
 * a height in cm) is not dropped: it's returned in `unread` for `legacy`.
 */
function readIdentity(src: Obj): { identity: Identity; unread: Obj } {
	const identity = blankIdentity();
	const unread: Obj = {};
	for (const f of TEXT_FIELDS) identity[f] = text(src[f]);
	for (const f of CHECKED_FIELDS) {
		const raw = src[f];
		const value = READERS[f](raw);
		(identity as Record<CheckedField, unknown>)[f] = value;
		if (value === null && raw !== null && raw !== undefined && text(raw).trim() !== '')
			unread[f] = raw;
	}
	return { identity, unread };
}

function readAbility(x: unknown): AbilityInput {
	if (!isObj(x)) return blankAbility();
	return {
		base: wholeNumber(x.base),
		damage: points(x.damage),
		penalty: points(x.penalty),
		drain: points(x.drain)
	};
}

function readLevel(x: unknown): Level {
	const l = isObj(x) ? x : {};
	const hp = wholeNumber(l.hp);
	return {
		class: isClassId(l.class) ? l.class : null,
		hp: hp !== null && hp > 0 ? hp : null,
		favored: l.favored === 'hp' || l.favored === 'skill' ? l.favored : null
	};
}

function readEffect(x: unknown, i: number): Effect | null {
	if (!isObj(x)) return null;
	const modifiers = (Array.isArray(x.modifiers) ? x.modifiers : []).flatMap(
		(m): EffectModifier[] => {
			if (!isObj(m)) return [];
			const value = wholeNumber(m.value);
			const type = m.type as BonusType;
			const target = m.target as string;
			const [kind, ability] = typeof target === 'string' ? target.split('.') : [];
			if (
				value === null ||
				!BONUS_TYPES.includes(type) ||
				kind !== 'ability' ||
				!isAbility(ability)
			)
				return [];
			return [{ target: `ability.${ability}`, type, value }];
		}
	);
	return {
		id: text(x.id) || `effect-${i + 1}`,
		name: text(x.name),
		active: x.active !== false,
		modifiers
	};
}

/** A current (schema 2) sheet, tolerating missing or malformed parts. */
function readCurrent(d: Obj): Sheet {
	const s = blankSheet();
	s.name = text(d.name);
	const { identity, unread } = readIdentity(isObj(d.identity) ? d.identity : {});
	s.identity = identity;
	s.race = isRaceId(d.race) ? d.race : null;
	s.raceAbility = isAbility(d.raceAbility) ? d.raceAbility : null;
	const abilities = isObj(d.abilities) ? d.abilities : {};
	for (const a of ABILITIES) s.abilities[a] = readAbility(abilities[a]);
	const ups: unknown[] = Array.isArray(d.levelUps) ? d.levelUps : [];
	s.levelUps = LEVEL_UP_LEVELS.map((_, i) => (isAbility(ups[i]) ? ups[i] : null));
	const levels: unknown[] = Array.isArray(d.levels) ? d.levels.slice(0, MAX_LEVEL) : [];
	s.levels = levels.map(readLevel);
	s.favoredClass = isClassId(d.favoredClass) ? d.favoredClass : null;
	s.effects = (Array.isArray(d.effects) ? d.effects : []).flatMap((e, i) => readEffect(e, i) ?? []);
	s.notes = text(d.notes);
	s.legacy = { ...unread, ...(isObj(d.legacy) ? d.legacy : {}) };
	return s;
}

/**
 * An old free-text sheet (the old site, or this app before schema 2). Fields
 * that map cleanly become inputs; everything else is kept, as entered, in
 * `legacy`. A value that's taken is removed from `legacy` so it isn't shown twice.
 */
function readOld(d: Obj): Sheet {
	const s = blankSheet();
	const rest: Obj = { ...d };
	const take = (key: string) => {
		const v = rest[key];
		delete rest[key];
		return v;
	};
	s.name = text(take('name'));
	const { identity, unread } = readIdentity(d);
	s.identity = { ...identity, player: '' };
	for (const f of [...TEXT_FIELDS, ...CHECKED_FIELDS]) {
		if (f !== 'player' && !(f in unread)) take(f);
	}
	const raceText = text(d.race);
	const race = raceFromText(raceText);
	if (race) {
		s.race = race;
		take('race');
	}
	if (isObj(d.abilities)) {
		const left: Obj = { ...d.abilities };
		for (const a of ABILITIES) {
			const base = wholeNumber(left[a]);
			if (base !== null) {
				s.abilities[a].base = base;
				delete left[a];
			}
		}
		if (Object.keys(left).length === 0) take('abilities');
		else rest.abilities = left;
	}
	s.notes = text(take('notes'));
	delete rest.schema;
	s.legacy = rest;
	return s;
}

/** Read whatever the server holds into a current sheet. */
export function readSheet(data: unknown): Sheet {
	if (!isObj(data)) return blankSheet();
	return data.schema === SCHEMA ? readCurrent(data) : readOld(data);
}
