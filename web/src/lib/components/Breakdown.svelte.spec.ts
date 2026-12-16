import { page, userEvent } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { RULES } from '#lib/rules/text.js';
import { signed } from '#lib/rules/abilities.js';
import Breakdown from './Breakdown.svelte';

const result = {
	value: 19,
	parts: [
		{ label: 'Base score', value: 14, applied: true },
		{ label: "Bull's Strength (enhancement)", value: 4, applied: true },
		{
			label: 'Belt +2 (enhancement)',
			value: 2,
			applied: false,
			reason: "Doesn't stack: only the highest enhancement bonus applies."
		}
	]
};

describe('Breakdown.svelte', () => {
	it('shows the value; activating it explains every part and the rule', async () => {
		await render(Breakdown, { label: 'Strength score', result, rules: [RULES.stacking] });
		const button = page.getByRole('button', {
			name: "Strength score: 19. Show how it's worked out"
		});
		await expect.element(button).toHaveTextContent('19');
		const panel = page.getByRole('dialog', { name: 'Strength score: 19' });
		// Closed popovers are hidden from everyone, assistive tech included.
		expect(panel.query()).toBeNull();

		await button.click();
		await expect.element(panel).toBeVisible();
		await expect.element(panel.getByRole('rowheader', { name: 'Base score' })).toBeVisible();
		// The starting value as is; adjustments signed, as the book writes them.
		await expect.element(panel.getByRole('cell', { name: '14', exact: true })).toBeVisible();
		await expect.element(panel.getByRole('cell', { name: '+4', exact: true })).toBeVisible();
		await expect
			.element(
				panel.getByText("Not counted: Doesn't stack: only the highest enhancement bonus applies.")
			)
			.toBeVisible();
		const link = panel.getByRole('link', { name: 'Core Rulebook, Glossary: Bonus' });
		await expect.element(link).toHaveAttribute('href', RULES.stacking.url);
		await expect.element(link).toHaveAttribute('target', '_blank');
		await expect.element(panel.getByText(RULES.stacking.quotes[1])).toBeVisible();

		await panel.getByRole('button', { name: 'Close' }).click();
		await expect.poll(() => panel.query()).toBeNull();
	});

	it('opens from the keyboard and closes with Escape', async () => {
		await render(Breakdown, { label: 'Strength modifier', result, format: signed });
		const button = page.getByRole('button', { name: /Strength modifier: \+19/ });
		await expect.element(button).toHaveTextContent('+19');
		await userEvent.tab();
		await expect.element(button).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		const panel = page.getByRole('dialog', { name: 'Strength modifier: +19' });
		await expect.element(panel).toBeVisible();
		// Parts use the same format, and with no rules there is no quote.
		await expect.element(panel.getByText('+14')).toBeVisible();
		expect(panel.getByRole('blockquote').elements()).toHaveLength(0);
		await userEvent.keyboard('{Escape}');
		await expect.poll(() => panel.query()).toBeNull();
	});
});
