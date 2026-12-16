/**
 * What levels give (RTM RULES-4, RULES-6): base attack bonus, base saves, hit
 * points and skill ranks, from the classes taken at each level. Rules and
 * sources: docs/rules/classes.md.
 */
import type { AbilityResult, Derived, Part } from './abilities';
import { CLASSES, baseAttack, baseSave, type ClassId, type SaveName } from './classes';
import { RACES } from './races';
import { ABILITY_NAMES, LEVEL_UP_LEVELS, type Ability, type Sheet } from './sheet';
import { ALIGNMENTS } from './vitals';

export const SAVE_NAMES: Record<SaveName, string> = {
	fort: 'Fortitude',
	ref: 'Reflex',
	will: 'Will'
};

/** "Apply your Constitution/Dexterity/Wisdom modifier to your … saving throws" (pg. 180). */
export const SAVE_ABILITY: Record<SaveName, Ability> = { fort: 'con', ref: 'dex', will: 'wis' };

export type LevelsResult = {
	characterLevel: number;
	/** Levels per class, in the order first taken. */
	classLevels: { class: ClassId; levels: number }[];
	bab: Derived;
	saves: Record<SaveName, Derived>;
	/** `null` until every level's Hit Die is known. */
	hp: Derived | null;
	/** Levels (1-based) still missing a Hit Die roll. */
	missingRolls: number[];
	skillRanks: Derived;
	/** Rules the character breaks, in words. */
	problems: string[];
};

const ordinal = (n: number) => {
	const tens = n % 100;
	if (tens >= 11 && tens <= 13) return `${n}th`;
	return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};
export { ordinal };

const total = (parts: Part[]) => parts.reduce((t, p) => t + p.value, 0);
const sum = (ns: number[]) => ns.reduce((t, n) => t + n, 0);
const modifierOf = (r: AbilityResult) => r.modifier?.value ?? null;

/** Ability score increases earned so far: one at each of 4th, 8th, 12th, 16th, 20th. */
export function earnedLevelUps(sheet: Sheet): number {
	return LEVEL_UP_LEVELS.filter((l) => l <= sheet.levels.length).length;
}

export function deriveLevels(
	sheet: Sheet,
	abilities: Record<Ability, AbilityResult>
): LevelsResult {
	const classLevels: LevelsResult['classLevels'] = [];
	for (const l of sheet.levels) {
		if (!l.class) continue;
		const entry = classLevels.find((c) => c.class === l.class);
		if (entry) entry.levels++;
		else classLevels.push({ class: l.class, levels: 1 });
	}

	// "adds all of the hit points, base attack bonuses, and saving throw bonuses" (pg. 30)
	const babParts: Part[] = classLevels.map((c) => ({
		label: `${CLASSES[c.class].name} ${c.levels}`,
		value: baseAttack(CLASSES[c.class].bab, c.levels),
		applied: true
	}));

	const saves = {} as Record<SaveName, Derived>;
	for (const save of ['fort', 'ref', 'will'] as const) {
		const parts: Part[] = classLevels.map((c) => ({
			label: `${CLASSES[c.class].name} ${c.levels} (${CLASSES[c.class].saves[save]} save)`,
			value: baseSave(CLASSES[c.class].saves[save], c.levels),
			applied: true
		}));
		const ability = SAVE_ABILITY[save];
		const mod = modifierOf(abilities[ability]);
		if (mod !== null)
			parts.push({ label: `${ABILITY_NAMES[ability]} modifier`, value: mod, applied: true });
		saves[save] = { value: total(parts), parts };
	}

	const problems: string[] = [];
	sheet.levels.forEach((l, i) => {
		if (!l.class) problems.push(`${ordinal(i + 1)} level has no class yet.`);
	});
	const alignment = sheet.identity.alignment;
	for (const c of classLevels) {
		const info = CLASSES[c.class];
		if (alignment && info.allowed && !info.allowed(alignment))
			problems.push(
				`${info.name}s must be ${info.alignmentText.replace(/\.$/, '').toLowerCase()}; this character is ${ALIGNMENTS[alignment]}.`
			);
	}

	const { hp, missingRolls } = hitPoints(sheet, modifierOf(abilities.con));
	return {
		characterLevel: sheet.levels.length,
		classLevels,
		bab: { value: total(babParts), parts: babParts },
		saves,
		hp,
		missingRolls,
		skillRanks: skillRanks(sheet, modifierOf(abilities.int)),
		problems
	};
}

const isFavored = (sheet: Sheet, cls: ClassId | null) => cls !== null && cls === sheet.favoredClass;

/**
 * Maximum Hit Die at 1st level, rolls after that, the Constitution modifier on
 * every roll ("a character always gains at least 1 hit point each time he
 * advances in level"), and +1 per favored class level that took hit points.
 */
function hitPoints(sheet: Sheet, con: number | null) {
	const missingRolls: number[] = [];
	const rolls: number[] = [];
	sheet.levels.forEach((l, i) => {
		if (!l.class) return;
		const roll = i === 0 ? CLASSES[l.class].hitDie : l.hp;
		if (roll === null) missingRolls.push(i + 1);
		else rolls.push(roll);
	});
	const first = sheet.levels[0]?.class;
	if (!first || missingRolls.length > 0 || sheet.levels.some((l) => !l.class))
		return { hp: null, missingRolls };

	const mod = con ?? 0;
	const parts: Part[] = [
		{
			label: `1st level: ${CLASSES[first].name} d${CLASSES[first].hitDie}, maximum`,
			value: rolls[0],
			applied: true
		}
	];
	if (rolls.length > 1)
		parts.push({
			label: `Hit Die rolls, levels 2–${rolls.length}`,
			value: sum(rolls.slice(1)),
			applied: true
		});
	const withCon = rolls.reduce((t, r) => t + Math.max(1, r + mod), 0);
	const conPart = withCon - sum(rolls);
	if (con !== null && conPart !== 0)
		parts.push({
			label: `Constitution ${mod >= 0 ? '+' : '–'}${Math.abs(mod)} × ${rolls.length} levels${conPart !== mod * rolls.length ? ' (at least 1 hp per level)' : ''}`,
			value: conPart,
			applied: true
		});
	const favored = sheet.levels.filter(
		(l) => isFavored(sheet, l.class) && l.favored === 'hp'
	).length;
	if (favored > 0)
		parts.push({ label: `Favored class: +1 × ${favored}`, value: favored, applied: true });
	return { hp: { value: total(parts), parts }, missingRolls };
}

/**
 * Ranks to spend: class ranks + Intelligence modifier each level, at least 1
 * per level; humans +1 per level; +1 per favored class level that took a rank.
 * Uses the current Intelligence modifier for every level.
 */
function skillRanks(sheet: Sheet, int: number | null): Derived {
	const mod = int ?? 0;
	const parts: Part[] = [];
	const byClass = new Map<ClassId, number[]>();
	for (const l of sheet.levels) {
		if (!l.class) continue;
		const ranks = Math.max(1, CLASSES[l.class].skillRanks + mod);
		byClass.set(l.class, [...(byClass.get(l.class) ?? []), ranks]);
	}
	for (const [cls, per] of byClass) {
		const info = CLASSES[cls];
		parts.push({
			label: `${info.name} ${per.length}: (${info.skillRanks} + Int ${mod >= 0 ? '+' : '–'}${Math.abs(mod)}, at least 1) × ${per.length}`,
			value: sum(per),
			applied: true
		});
	}
	const counted = sheet.levels.filter((l) => l.class).length;
	if (sheet.race === 'human' && counted > 0)
		parts.push({ label: `${RACES.human.name}: +1 per level`, value: counted, applied: true });
	const favored = sheet.levels.filter(
		(l) => isFavored(sheet, l.class) && l.favored === 'skill'
	).length;
	if (favored > 0)
		parts.push({ label: `Favored class: +1 × ${favored}`, value: favored, applied: true });
	return { value: total(parts), parts };
}
