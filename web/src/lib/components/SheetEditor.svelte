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
		IDENTITY_FIELDS,
		readSheet,
		wholeNumber,
		type Ability,
		type IdentityField,
		type Sheet
	} from '#lib/rules/sheet.js';
	import { RULES } from '#lib/rules/text.js';
	import Breakdown from './Breakdown.svelte';

	type Props = {
		api: CharactersApi;
		id: string;
		onSignedOut: () => void;
		/** Autosave delay and timers (tests). */
		delayMs?: number;
		timers?: Timers;
	};

	let { api, id, onSignedOut, delayMs, timers }: Props = $props();

	let sheet = $state<Sheet | null>(null);
	let error = $state<string | null>(null);
	let status = $state<SaveStatus>({ kind: 'saved' });
	let saver: Saver<Sheet> | null = null;

	const FIELD_LABELS: Record<IdentityField, string> = {
		player: 'Player',
		alignment: 'Alignment',
		deity: 'Deity',
		homeland: 'Homeland',
		gender: 'Gender',
		age: 'Age',
		height: 'Height',
		weight: 'Weight',
		hair: 'Hair',
		eyes: 'Eyes'
	};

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

{#if error}
	<p role="alert">{error}</p>
	<button type="button" onclick={load}>Retry</button>
{:else if !sheet}
	<p aria-busy="true">Loading…</p>
{:else}
	{@const results = deriveAbilities(sheet)}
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
			{#each IDENTITY_FIELDS as f (f)}
				<label>
					{`${FIELD_LABELS[f]}`}
					<input bind:value={sheet.identity[f]} oninput={changed} autocomplete="off" />
				</label>
			{/each}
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
	}
	h1 {
		margin-block-end: 0;
	}
	.status {
		font-size: 0.875rem;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: 0.75rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.scroll {
		overflow-x: auto;
	}
	.scroll:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}
	table {
		border-collapse: collapse;
	}
	th,
	td {
		padding: 0.3rem 0.6rem 0.3rem 0;
		text-align: left;
	}
	input[type='number'] {
		width: 5ch;
	}
	.warning {
		display: block;
		font-size: 0.875rem;
	}
	.losses {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
		gap: 0.5rem;
	}
	.losses label {
		flex-direction: row;
		justify-content: space-between;
		text-transform: capitalize;
	}
	pre {
		overflow-x: auto;
		white-space: pre-wrap;
		font-size: 0.875rem;
	}
</style>
