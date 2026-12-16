/**
 * Helper text and rule checks for the identity fields (RTM RULES-15): the player
 * sees what the rules expect right beside each box, and when something is off,
 * which rule says so, without opening the rulebook.
 */
import { RACES } from './races';
import type { Sheet } from './sheet';
import {
	AGE_CATEGORY_NAMES,
	AGES,
	AGE_URL,
	HEIGHT_URL,
	ageCategory,
	ageIssue,
	agingAdjustment,
	bodyIssue,
	bodyRange,
	feetAndInches,
	sexFromGender
} from './vitals';
import { signed } from './abilities';

export type Hint = {
	text: string;
	/** True when the value breaks a rule. */
	problem: boolean;
	source: string;
	url: string;
};

const CHOOSE_RACE = 'Choose a race to check this against the rules.';
const AGE_SOURCE = 'Core Rulebook pg. 168, Tables 7-1 and 7-2';
const BODY_SOURCE = 'Core Rulebook pg. 169, Table 7-3';

export function ageHint(sheet: Sheet): Hint {
	const { race } = sheet;
	const { age } = sheet.identity;
	const base = { problem: false, source: AGE_SOURCE, url: AGE_URL };
	if (!race) return { ...base, text: CHOOSE_RACE };
	const name = RACES[race].name;
	const issue = ageIssue(race, name, age);
	if (issue) return { text: issue.message, problem: true, source: issue.source, url: issue.url };
	const t = AGES[race];
	if (age === null)
		return {
			...base,
			text: `${name}: adult at ${t.adulthood}, middle age at ${t.middle}, old at ${t.old}, venerable at ${t.venerable}.`
		};
	const category = ageCategory(race, age);
	const physical = agingAdjustment(category, 'str');
	if (physical === 0) return { ...base, text: `${AGE_CATEGORY_NAMES[category]}.` };
	const mental = agingAdjustment(category, 'int');
	return {
		...base,
		text: `${AGE_CATEGORY_NAMES[category]}: ${signed(physical)} Str, Dex and Con; ${signed(mental)} Int, Wis and Cha (included in ability scores).`
	};
}

export function bodyHint(sheet: Sheet, what: 'height' | 'weight'): Hint {
	const { race } = sheet;
	const base = { problem: false, source: BODY_SOURCE, url: HEIGHT_URL };
	if (!race) return { ...base, text: CHOOSE_RACE };
	const name = RACES[race].name;
	const { gender } = sheet.identity;
	const issue = bodyIssue(race, name, gender, what, sheet.identity[what]);
	if (issue) return { text: issue.message, problem: true, source: issue.source, url: issue.url };
	const sex = sexFromGender(gender);
	const r = bodyRange(race, sex, what);
	const show = what === 'height' ? feetAndInches : (n: number) => `${n} lbs.`;
	const who = sex ? `${sex} ${name.toLowerCase()}` : name.toLowerCase();
	return { ...base, text: `Usual for a ${who}: ${show(r.min)} to ${show(r.max)}` };
}

/** Why height and weight can't be rolled yet, or null when they can. */
export function rollBlocker(sheet: Sheet): string | null {
	if (!sheet.race) return 'Choose a race to roll height and weight.';
	if (!sexFromGender(sheet.identity.gender))
		return 'Table 7-3 has male and female rows: enter Male or Female as gender to roll.';
	return null;
}
