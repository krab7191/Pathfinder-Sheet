import { describe, expect, it } from 'vitest';
import { BONUS_TYPES, combine, stacks, type Modifier } from './stacking';

const m = (value: number, type: Modifier['type'], source: string): Modifier => ({
	value,
	type,
	source
});

const applied = (r: ReturnType<typeof combine>) =>
	r.parts.filter((p) => p.applied).map((p) => p.source);

describe('stacking (Core Rulebook glossary: Bonus, Stacking)', () => {
	it('knows every bonus type, and which ones add up', () => {
		expect(BONUS_TYPES).toHaveLength(20);
		expect(BONUS_TYPES.filter(stacks)).toEqual(['circumstance', 'dodge', 'racial', 'untyped']);
	});

	it('nothing gives zero', () => {
		expect(combine([])).toEqual({ total: 0, parts: [] });
	});

	it('same type: only the greater bonus applies (e.g. two enhancement bonuses)', () => {
		const r = combine([
			m(2, 'enhancement', "Bull's Strength"),
			m(4, 'enhancement', 'Belt of giant strength +4')
		]);
		expect(r.total).toBe(4);
		expect(applied(r)).toEqual(['Belt of giant strength +4']);
		expect(r.parts[0]).toMatchObject({
			applied: false,
			reason: "Doesn't stack: only the highest enhancement bonus applies."
		});
	});

	it('the first of two equal bonuses is the one counted', () => {
		const r = combine([m(2, 'morale', 'Bless'), m(2, 'morale', 'Heroism')]);
		expect(r.total).toBe(2);
		expect(applied(r)).toEqual(['Bless']);
	});

	it('a later, bigger bonus replaces an earlier one of the same type', () => {
		const r = combine([m(1, 'luck', 'A'), m(3, 'luck', 'B'), m(2, 'luck', 'C')]);
		expect(r.total).toBe(3);
		expect(applied(r)).toEqual(['B']);
		expect(r.parts.map((p) => p.applied)).toEqual([false, true, false]);
	});

	it('different types add up', () => {
		const r = combine([m(2, 'enhancement', 'A'), m(2, 'morale', 'B'), m(1, 'luck', 'C')]);
		expect(r.total).toBe(5);
	});

	it('dodge, circumstance, racial and untyped bonuses from different sources stack', () => {
		for (const type of ['dodge', 'circumstance', 'racial', 'untyped'] as const) {
			expect(combine([m(1, type, 'A'), m(2, type, 'B')]).total, type).toBe(3);
		}
	});

	it('but the same source only counts once, even for stacking types', () => {
		const r = combine([m(1, 'dodge', 'Dodge feat'), m(1, 'dodge', 'Dodge feat')]);
		expect(r.total).toBe(1);
		expect(r.parts[1]).toMatchObject({
			applied: false,
			reason: 'Same source as a bigger one: an effect only counts once.'
		});
		// …and the bigger of the two is the one kept.
		const r2 = combine([m(1, 'untyped', 'Ruling'), m(3, 'untyped', 'Ruling')]);
		expect(r2.total).toBe(3);
		expect(r2.parts.map((p) => p.applied)).toEqual([false, true]);
	});

	it('penalties stack with each other and with bonuses', () => {
		const r = combine([
			m(-2, 'untyped', 'Shaken'),
			m(-1, 'untyped', 'Sickened'),
			m(-2, 'morale', 'Fear aura'),
			m(-1, 'morale', 'Other fear'),
			m(3, 'morale', 'Heroism')
		]);
		expect(r.total).toBe(-3);
		expect(r.parts.every((p) => p.applied)).toBe(true);
	});

	it('the same penalty applied twice only counts once (its worst)', () => {
		const r = combine([m(-1, 'untyped', 'Fatigued'), m(-2, 'untyped', 'Fatigued')]);
		expect(r.total).toBe(-2);
	});

	it('a penalty and a bonus from the same source are separate', () => {
		// Rage: +4 morale to Str, -2 untyped to AC; different signs, both count.
		expect(combine([m(4, 'morale', 'Rage'), m(-2, 'morale', 'Rage')]).total).toBe(2);
	});

	it('zero bonuses are harmless', () => {
		expect(combine([m(0, 'luck', 'A'), m(1, 'luck', 'B')]).total).toBe(1);
	});
});
