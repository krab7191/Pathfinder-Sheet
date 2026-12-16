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

export const IDENTITY_FIELDS = [
	'player',
	'alignment',
	'deity',
	'homeland',
	'gender',
	'age',
	'height',
	'weight',
	'hair',
	'eyes'
] as const;
export type IdentityField = (typeof IDENTITY_FIELDS)[number];

export type Sheet = {
	schema: 2;
	name: string;
	identity: Record<IdentityField, string>;
	race: RaceId | null;
	/** For races with "+2 to One Ability Score". */
	raceAbility: Ability | null;
	abilities: Record<Ability, AbilityInput>;
	effects: Effect[];
	notes: string;
	/** Fields from an older sheet that don't map onto inputs (yet). Never dropped. */
	legacy: Record<string, unknown>;
};

export const SCHEMA = 2;

export function blankAbility(): AbilityInput {
	return { base: null, damage: 0, penalty: 0, drain: 0 };
}

export function blankSheet(): Sheet {
	return {
		schema: SCHEMA,
		name: '',
		identity: Object.fromEntries(IDENTITY_FIELDS.map((f) => [f, ''])) as Sheet['identity'],
		race: null,
		raceAbility: null,
		abilities: Object.fromEntries(ABILITIES.map((a) => [a, blankAbility()])) as Sheet['abilities'],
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

function readAbility(x: unknown): AbilityInput {
	if (!isObj(x)) return blankAbility();
	return {
		base: wholeNumber(x.base),
		damage: points(x.damage),
		penalty: points(x.penalty),
		drain: points(x.drain)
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
	const identity = isObj(d.identity) ? d.identity : {};
	for (const f of IDENTITY_FIELDS) s.identity[f] = text(identity[f]);
	s.race = isRaceId(d.race) ? d.race : null;
	s.raceAbility = isAbility(d.raceAbility) ? d.raceAbility : null;
	const abilities = isObj(d.abilities) ? d.abilities : {};
	for (const a of ABILITIES) s.abilities[a] = readAbility(abilities[a]);
	s.effects = (Array.isArray(d.effects) ? d.effects : []).flatMap((e, i) => readEffect(e, i) ?? []);
	s.notes = text(d.notes);
	s.legacy = isObj(d.legacy) ? d.legacy : {};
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
	for (const f of IDENTITY_FIELDS) {
		if (f === 'player') continue;
		s.identity[f] = text(take(f));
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
