<script lang="ts">
	import '../app.css';
	import { settingsStore } from '#lib/state/settings.svelte.ts';

	import type { Snippet } from 'svelte';
	import { initVitalsObserver } from '#lib/core/observability/vitals.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	$effect(() => {
		document.documentElement.lang = settingsStore.language;
	});

	$effect(() => {
		settingsStore.loadLanguage();
		initVitalsObserver();
		sessionStore.checkCrashMarker();
	});
</script>

<svelte:window onlanguagechange={() => {
	if (settingsStore.isLanguageAuto) settingsStore.loadLanguage();
}} />

{@render children()}
