<script lang="ts">
	// Thin wiring only: behaviour lives in #lib and is unit-tested there; this
	// file is covered by the Playwright e2e suite (docs/DECISIONS.md D17).
	// The server enforces admin-only access; this check just explains it.
	import { resolve } from '$app/paths';
	import UserAdmin from '#lib/components/UserAdmin.svelte';
	import { adminApi, fetchMe, loginUrl } from '#lib/api.js';

	const signedOut = () => location.assign(loginUrl(location));
	const me = fetchMe();
</script>

<svelte:head>
	<title>Users · charsheet</title>
</svelte:head>

<main>
	<p><a href={resolve('/')}>← Back</a></p>
	<h1>Users</h1>
	{#await me}
		<p aria-busy="true">Loading…</p>
	{:then user}
		{#if user.role === 'admin'}
			<UserAdmin api={adminApi()} me={user.username} onSignedOut={signedOut} />
		{:else}
			<p>This page is for admins.</p>
		{/if}
	{:catch error}
		<p role="alert">{error instanceof Error ? error.message : String(error)}</p>
	{/await}
</main>
