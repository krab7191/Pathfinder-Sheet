<script lang="ts">
	// Thin wiring only: behaviour lives in #lib and is unit-tested there; this
	// file is covered by the Playwright e2e suite (docs/DECISIONS.md D17).
	import Account from '#lib/components/Account.svelte';
	import { fetchMe, loginUrl } from '#lib/api.js';
</script>

<svelte:head>
	<title>charsheet</title>
</svelte:head>

<main>
	<h1>charsheet</h1>
	<Account load={() => fetchMe()} onSignedOut={() => location.assign(loginUrl(location))} />
</main>
