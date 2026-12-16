<script lang="ts">
	// One character's sheet (D27). The player edits inputs; everything the rules
	// determine is calculated and explains itself. Saves automatically.
	import { onDestroy, onMount } from 'svelte';
	import { NotSignedInError, type CharactersApi } from '#lib/api.js';
	import { Saver, type SaveStatus, type Timers } from '#lib/saver.js';
	import { deriveAbilities, signed } from '#lib/rules/abilities.js';
	import { RACES, raceFromText, type RaceId } from '#lib/rules/races.js';
	import {
		ABILITIES,
		ABILITY_NAMES,
		readSheet,
		wholeNumber,
		type Ability,
		type Sheet,
		type TextField
	} from '#lib/rules/sheet.js';
	import {
		ALIGNMENTS,
		rollBody,
		sexFromGender,
		type AlignmentId,
		type Sex
	} from '#lib/rules/vitals.js';
	import { ageHint, bodyHint, rollBlocker, type Hint } from '#lib/rules/identity.js';
	import { RULES } from '#lib/rules/text.js';
	import Breakdown from './Breakdown.svelte';

	type Props = {
		api: CharactersApi;
		id: string;
		onSignedOut: () => void;
		/** Autosave delay and timers (tests). */
		delayMs?: number;
		timers?: Timers;
		/** Dice (tests). */
		random?: () => number;
	};

	let { api, id, onSignedOut, delayMs, timers, random = Math.random }: Props = $props();

	let sheet = $state<Sheet | null>(null);
	let error = $state<string | null>(null);
	let status = $state<SaveStatus>({ kind: 'saved' });
	let saver: Saver<Sheet> | null = null;

	/** What the player typed that can't be stored (a negative age), per field. */
	type Checked = 'age' | 'height' | 'weight';
	let entryErrors = $state<Partial<Record<Checked, string>>>({});

	const race = $derived(sheet?.race ? RACES[sheet.race] : null);
	const legacyText = $derived(
		sheet && Object.keys(sheet.legacy).length > 0 ? JSON.stringify(sheet.legacy, null, 2) : null
	);

	function statusText(s: SaveStatus): string {
		switch (s.kind) {
			case 'saved':
				return 'All changes saved';
			case 'unsaved':
				return 'Unsaved changes…';
			case 'saving':
				return 'Saving…';
			default:
				return `Not saved: ${s.message}`;
		}
	}

	/** Load (or, after a conflict, reload) the latest saved version. */
	async function load() {
		error = null;
		try {
			const c = await api.get(id);
			status = { kind: 'saved' };
			saver = new Saver<Sheet>({
				revision: c.revision,
				save: (revision, data) => api.save(id, revision, data),
				onStatus: (s) => (status = s),
				onSignedOut,
				...(delayMs === undefined ? {} : { delayMs }),
				...(timers === undefined ? {} : { timers })
			});
			sheet = readSheet(c.data);
		} catch (e) {
			if (e instanceof NotSignedInError) onSignedOut();
			else error = e instanceof Error ? e.message : String(e);
		}
	}

	/** Every edit goes through here. */
	function changed() {
		saver?.change($state.snapshot(sheet) as Sheet);
	}

	// The dropdowns show and take names; the sheet stores ids.
	const getRaceName = () => (sheet?.race ? RACES[sheet.race].name : '');

	function setRace(name: string) {
		const s = sheet as Sheet;
		s.race = raceFromText(name);
		if (!s.race || !RACES[s.race].chooseOneAbility) s.raceAbility = null;
		changed();
	}

	const getRaceAbilityName = () => (sheet?.raceAbility ? ABILITY_NAMES[sheet.raceAbility] : '');

	function setRaceAbility(name: string) {
		const s = sheet as Sheet;
		s.raceAbility = ABILITIES.find((a) => ABILITY_NAMES[a] === name) ?? null;
		changed();
	}

	function textField(f: TextField, value: string) {
		(sheet as Sheet).identity[f] = value;
		changed();
	}

	const getAlignmentName = () =>
		sheet?.identity.alignment ? ALIGNMENTS[sheet.identity.alignment] : '';

	function setAlignment(name: string) {
		const ids = Object.keys(ALIGNMENTS) as AlignmentId[];
		(sheet as Sheet).identity.alignment = ids.find((a) => ALIGNMENTS[a] === name) ?? null;
		changed();
	}

	/**
	 * A whole number for a field, or why it can't be one. Empty clears the field.
	 * Rejected entries aren't stored; the message stays until it's fixed.
	 */
	function entry(field: Checked, value: string, min: number, what: string): number | null | false {
		const t = value.trim();
		const n = wholeNumber(t);
		const problem =
			t === ''
				? null
				: n === null
					? `${what} is a whole number.`
					: n < min
						? `${what} can't be ${min === 0 ? 'negative' : 'zero or less'}.`
						: null;
		if (problem) {
			entryErrors[field] = problem;
			return false;
		}
		delete entryErrors[field];
		return t === '' ? null : n;
	}

	function setAge(value: string) {
		const n = entry('age', value, 0, 'Age');
		if (n === false) return;
		(sheet as Sheet).identity.age = n;
		changed();
	}

	function setWeight(value: string) {
		const n = entry('weight', value, 1, 'Weight');
		if (n === false) return;
		(sheet as Sheet).identity.weight = n;
		changed();
	}

	const feet = (h: number | null) => (h === null ? '' : String(Math.floor(h / 12)));
	const inches = (h: number | null) => (h === null ? '' : String(h % 12));

	function setHeight(part: 'ft' | 'in', value: string) {
		const s = sheet as Sheet;
		const h = s.identity.height;
		const n = entry('height', value, 0, part === 'ft' ? 'Feet' : 'Inches');
		if (n === false) return;
		if (part === 'in' && n !== null && n > 11) {
			entryErrors.height = 'Inches go from 0 to 11.';
			return;
		}
		const ft = part === 'ft' ? (n ?? 0) : Math.floor((h ?? 0) / 12);
		const inch = part === 'in' ? (n ?? 0) : (h ?? 0) % 12;
		s.identity.height = ft * 12 + inch > 0 ? ft * 12 + inch : null;
		changed();
	}

	function roll() {
		const s = sheet as Sheet;
		const body = rollBody(s.race as RaceId, sexFromGender(s.identity.gender) as Sex, random);
		s.identity.height = body.height;
		s.identity.weight = body.weight;
		delete entryErrors.height;
		delete entryErrors.weight;
		changed();
	}

	const hintId = (f: Checked) => fieldId(`${f}-hint`);
	const invalid = (f: Checked, h: Hint): 'true' | 'false' =>
		f in entryErrors || h.problem ? 'true' : 'false';

	function setBase(a: Ability, value: string) {
		(sheet as Sheet).abilities[a].base = wholeNumber(value);
		changed();
	}

	function setLoss(a: Ability, kind: 'damage' | 'penalty' | 'drain', value: string) {
		(sheet as Sheet).abilities[a][kind] = Math.max(0, wholeNumber(value) ?? 0);
		changed();
	}

	function raceFacts(r: (typeof RACES)[RaceId]): string {
		const steady = r.speedNeverReducedByLoad ? ' Never reduced by armor or load.' : '';
		return `${r.size}, speed ${r.speed} ft.${steady} Languages: ${r.languages}.`;
	}
	const fieldId = (name: string) => `${id}-${name}`;
	const lossLabel = (a: Ability, kind: string) => `${ABILITY_NAMES[a]} ${kind}`;
	const stateText = (s: string) =>
		s === 'dead'
			? 'Dead: Constitution damage equals the score'
			: 'Unconscious: damage equals the score';

	/** The browser tab says which character this is. */
	function pageTitle(s: Sheet | null, err: string | null): string {
		const what = err ? err : s ? s.name.trim() || 'Unnamed character' : 'Loading character';
		return `${what} · charsheet`;
	}

	function warnIfUnsaved(e: BeforeUnloadEvent) {
		if (saver?.dirty) {
			void saver.flush();
			e.preventDefault();
		}
	}

	// Set directly: <svelte:head><title> compiles to an untestable `?? ''` branch.
	$effect(() => {
		document.title = pageTitle(sheet, error);
	});

	onMount(load);
	onDestroy(() => void saver?.flush());
</script>

<svelte:window onbeforeunload={warnIfUnsaved} />

{#snippet text(f: TextField, label: string)}
	<label>
		{`${label}`}
		<input
			value={(sheet as Sheet).identity[f]}
			oninput={(e) => textField(f, e.currentTarget.value)}
			autocomplete="off"
		/>
	</label>
{/snippet}

{#snippet hint(f: Checked, h: Hint)}
	<p class="hint" id={hintId(f)} data-problem={`${f in entryErrors || h.problem}`}>
		{`${entryErrors[f] ?? h.text}`}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external rules page, not an app route -->
		<a href={h.url} target="_blank" rel="noopener noreferrer">{h.source}</a>
	</p>
{/snippet}

{#if error}
	<p role="alert">{error}</p>
	<button type="button" onclick={load}>Retry</button>
{:else if !sheet}
	<p aria-busy="true">Loading…</p>
{:else}
	{@const results = deriveAbilities(sheet)}
	{@const age = ageHint(sheet)}
	{@const height = bodyHint(sheet, 'height')}
	{@const weight = bodyHint(sheet, 'weight')}
	{@const blocker = rollBlocker(sheet)}
	<header>
		<h1>{sheet.name.trim() || 'Unnamed character'}</h1>
		<p role="status" class="status" data-kind={status.kind}>{statusText(status)}</p>
		{#if status.kind === 'conflict'}
			<button type="button" onclick={load}>Reload</button>
		{:else if status.kind === 'error'}
			<button type="button" onclick={() => saver?.retry()}>Retry saving</button>
		{/if}
	</header>

	<section aria-labelledby={fieldId('identity')}>
		<h2 id={fieldId('identity')}>Character</h2>
		<div class="grid">
			<label>
				Name
				<input bind:value={sheet.name} oninput={changed} autocomplete="off" />
			</label>
			{@render text('player', 'Player')}
			<label>
				Alignment
				<select bind:value={getAlignmentName, setAlignment}>
					<!-- Static, like the race list; a test keeps it in step with ALIGNMENTS. -->
					<option value="">Choose an alignment</option>
					<option>Lawful Good</option>
					<option>Neutral Good</option>
					<option>Chaotic Good</option>
					<option>Lawful Neutral</option>
					<option>Neutral</option>
					<option>Chaotic Neutral</option>
					<option>Lawful Evil</option>
					<option>Neutral Evil</option>
					<option>Chaotic Evil</option>
				</select>
			</label>
			{@render text('deity', 'Deity')}
			{@render text('homeland', 'Homeland')}
			{@render text('gender', 'Gender')}
			{@render text('hair', 'Hair')}
			{@render text('eyes', 'Eyes')}
		</div>
	</section>

	<section aria-labelledby={fieldId('race')}>
		<h2 id={fieldId('race')}>Race</h2>
		<label>
			Race
			<select bind:value={getRaceName, setRace}>
				<!-- Static, so Svelte adds no change checks; a test keeps it in step with RACES. -->
				<option value="">Choose a race</option>
				<option>Dwarf</option>
				<option>Elf</option>
				<option>Gnome</option>
				<option>Half-elf</option>
				<option>Half-orc</option>
				<option>Halfling</option>
				<option>Human</option>
			</select>
		</label>
		{#if race}
			{#if race.chooseOneAbility}
				<label>
					+2 to one ability score
					<select bind:value={getRaceAbilityName, setRaceAbility}>
						<!-- Static, like the race list; a test keeps it in step with ABILITY_NAMES. -->
						<option value="">Choose an ability</option>
						<option>Strength</option>
						<option>Dexterity</option>
						<option>Constitution</option>
						<option>Intelligence</option>
						<option>Wisdom</option>
						<option>Charisma</option>
					</select>
				</label>
			{/if}
			<p data-testid="race-facts">
				{raceFacts(race)}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external rules page, not an app route -->
				<a href={`${race.url}`} target="_blank" rel="noopener noreferrer">{`${race.name} rules`}</a>
			</p>
		{/if}
	</section>

	<section aria-labelledby={fieldId('vitals')}>
		<h2 id={fieldId('vitals')}>Age, height and weight</h2>
		<div class="grid vitals">
			<div class="field">
				<label for={fieldId('age')}>Age (years)</label>
				<input
					id={fieldId('age')}
					type="number"
					inputmode="numeric"
					min="0"
					step="1"
					value={sheet.identity.age ?? ''}
					aria-invalid={invalid('age', age)}
					aria-describedby={hintId('age')}
					oninput={(e) => setAge(e.currentTarget.value)}
				/>
				{@render hint('age', age)}
			</div>
			<fieldset class="field">
				<legend>Height</legend>
				<div class="pair">
					<label>
						<input
							type="number"
							inputmode="numeric"
							min="0"
							step="1"
							aria-label="Height, feet"
							value={feet(sheet.identity.height)}
							aria-invalid={invalid('height', height)}
							aria-describedby={hintId('height')}
							oninput={(e) => setHeight('ft', e.currentTarget.value)}
						/>
						ft.
					</label>
					<label>
						<input
							type="number"
							inputmode="numeric"
							min="0"
							max="11"
							step="1"
							aria-label="Height, inches"
							value={inches(sheet.identity.height)}
							aria-invalid={invalid('height', height)}
							aria-describedby={hintId('height')}
							oninput={(e) => setHeight('in', e.currentTarget.value)}
						/>
						in.
					</label>
				</div>
				{@render hint('height', height)}
			</fieldset>
			<div class="field">
				<label for={fieldId('weight')}>Weight (lbs.)</label>
				<input
					id={fieldId('weight')}
					type="number"
					inputmode="numeric"
					min="1"
					step="1"
					value={sheet.identity.weight ?? ''}
					aria-invalid={invalid('weight', weight)}
					aria-describedby={hintId('weight')}
					oninput={(e) => setWeight(e.currentTarget.value)}
				/>
				{@render hint('weight', weight)}
			</div>
		</div>
		<p class="roll">
			<button
				type="button"
				onclick={roll}
				disabled={blocker !== null}
				aria-describedby={fieldId('roll-hint')}
			>
				Roll height and weight
			</button>
			<span id={fieldId('roll-hint')} class="hint">
				{`${blocker ?? 'One roll on Table 7-3 sets both.'}`}
			</span>
		</p>
	</section>

	<section aria-labelledby={fieldId('abilities')}>
		<h2 id={fieldId('abilities')}>Ability scores</h2>
		<!-- Focusable so keyboard users can scroll it sideways on small screens. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="scroll" role="region" aria-label="Ability scores table" tabindex="0">
			<table>
				<thead>
					<tr>
						<th scope="col">Ability</th>
						<th scope="col">Base</th>
						<th scope="col">Score</th>
						<th scope="col">Modifier</th>
					</tr>
				</thead>
				<tbody>
					{#each ABILITIES as a (a)}
						{@const r = results[a]}
						<tr data-testid={`ability-${a}`}>
							<th scope="row">{ABILITY_NAMES[a]}</th>
							<td>
								<input
									type="number"
									inputmode="numeric"
									min="0"
									max="99"
									aria-label={`${ABILITY_NAMES[a]} base score`}
									value={sheet.abilities[a].base ?? ''}
									oninput={(e) => setBase(a, e.currentTarget.value)}
								/>
							</td>
							<td>
								{#if r.score}
									<Breakdown
										label={`${ABILITY_NAMES[a]} score`}
										result={r.score}
										rules={[RULES.abilityDamage, RULES.stacking]}
									/>
								{:else}—{/if}
							</td>
							<td>
								{#if r.modifier}
									<Breakdown
										label={`${ABILITY_NAMES[a]} modifier`}
										result={r.modifier}
										format={signed}
										rules={[RULES.abilityModifier, RULES.abilityDamage]}
									/>
								{:else}—{/if}
								{#if r.state !== 'normal'}
									<strong class="warning">{stateText(r.state)}</strong>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<details>
			<summary>Damage, penalties and drain</summary>
			<div class="losses">
				{#each ABILITIES as a (a)}
					<fieldset>
						<legend>{ABILITY_NAMES[a]}</legend>
						{#each ['damage', 'penalty', 'drain'] as const as kind (kind)}
							<label>
								{`${kind}`}
								<input
									type="number"
									inputmode="numeric"
									min="0"
									aria-label={lossLabel(a, kind)}
									value={sheet.abilities[a][kind]}
									oninput={(e) => setLoss(a, kind, e.currentTarget.value)}
								/>
							</label>
						{/each}
					</fieldset>
				{/each}
			</div>
		</details>
	</section>

	<section aria-labelledby={fieldId('notes')}>
		<h2 id={fieldId('notes')}>Notes</h2>
		<label>
			Notes
			<textarea bind:value={sheet.notes} oninput={changed} rows="6"></textarea>
		</label>
	</section>

	{#if legacyText}
		<section aria-labelledby={fieldId('legacy')}>
			<h2 id={fieldId('legacy')}>From your old sheet</h2>
			<p>
				These parts of the old sheet aren't calculated yet. They're kept exactly as entered and will
				move into the sheet as each part is built.
			</p>
			<pre data-testid="legacy">{legacyText}</pre>
		</section>
	{/if}
{/if}

<style>
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.5rem 1rem;
		border-bottom: 3px double var(--rule);
		margin-bottom: 0.5rem;
	}
	h1 {
		margin-block-end: 0.25rem;
	}
	.status {
		font-size: 0.875rem;
		font-style: italic;
		color: var(--ink-soft);
		margin: 0;
	}
	.status[data-kind='conflict'],
	.status[data-kind='error'] {
		color: var(--accent);
		font-weight: 700;
		font-style: normal;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: 0.75rem 1rem;
	}
	.vitals {
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		align-items: start;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		margin: 0;
	}
	fieldset.field {
		border: 0;
		padding: 0;
	}
	fieldset.field legend {
		font-family: var(--serif);
		font-size: 0.9rem;
		color: var(--ink-soft);
		padding: 0;
		margin-bottom: 0.2rem;
	}
	.pair {
		display: flex;
		gap: 0.75rem;
	}
	.pair label {
		flex-direction: row;
		align-items: center;
		gap: 0.35rem;
	}
	.hint {
		margin: 0.15rem 0 0;
		font-size: 0.85rem;
		color: var(--ink-soft);
	}
	.hint[data-problem='true'] {
		color: var(--accent);
		font-weight: 600;
	}
	.hint a {
		font-weight: normal;
		white-space: nowrap;
	}
	[aria-invalid='true'] {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.roll {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
		margin: 0.75rem 0 0;
	}
	.scroll {
		overflow-x: auto;
	}
	tbody th {
		font-family: var(--display);
		font-size: 0.95rem;
		letter-spacing: 0.04em;
	}
	input[type='number'] {
		width: 6ch;
		text-align: center;
	}
	.vitals input[type='number'] {
		width: 8ch;
	}
	.warning {
		display: block;
		font-size: 0.875rem;
		color: var(--accent);
	}
	.losses {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.losses label {
		flex-direction: row;
		justify-content: space-between;
		align-items: center;
		text-transform: capitalize;
	}
	pre {
		overflow-x: auto;
		white-space: pre-wrap;
		font-size: 0.875rem;
	}
</style>
