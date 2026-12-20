<script lang="ts">
	import '../app.css';
	import type { Snippet } from 'svelte';
	import { initVitalsObserver } from '#lib/core/observability/vitals.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	$effect(() => {
		initVitalsObserver();
		sessionStore.checkCrashMarker();
	});
</script>

{@render children()}
