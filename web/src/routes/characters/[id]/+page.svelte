<script lang="ts">
	// Thin wiring only: behaviour lives in #lib and is unit-tested there; this
	// file is covered by the Playwright e2e suite (docs/DECISIONS.md D17).
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import SheetEditor from '#lib/components/SheetEditor.svelte';
	import { charactersApi, loginUrl } from '#lib/api.js';
</script>

<main>
	<p><a href={resolve('/')}>← Your characters</a></p>
	{#key page.params.id}
		<SheetEditor
			api={charactersApi()}
			id={page.params.id ?? ''}
			onSignedOut={() => location.assign(loginUrl(location))}
		/>
	{/key}
</main>
