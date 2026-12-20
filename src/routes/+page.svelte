<script lang="ts">
	import { formatDecimalDe } from '#lib/core/be/calculator.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { BrowseTab } from '#lib/ui/BrowseSheet.svelte';
	import BrowseSheet from '#lib/ui/BrowseSheet.svelte';
	import CameraStep from '#lib/ui/CameraStep.svelte';
	import ConfirmStep from '#lib/ui/ConfirmStep.svelte';
	import SuggestionsStep from '#lib/ui/SuggestionsStep.svelte';
	import type { FoodItem, MealEntry } from '#lib/types/index.ts';

	let browseOpen = $state(false);
	let browseInitialTab = $state<BrowseTab>('all');
	let currentFileName = $state('Foto');
	let toastMessage = $state<string | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	function showToast(message: string) {
		toastMessage = message;
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			toastMessage = null;
		}, 2600);
	}

	$effect(() => {
		return () => {
			if (toastTimer) {
				clearTimeout(toastTimer);
				toastTimer = null;
			}
		};
	});

	function openBrowse(tab: BrowseTab) {
		browseInitialTab = tab;
		browseOpen = true;
	}

	function handleAnalyzeFile(file: File) {
		currentFileName = file.name || 'Foto';
		void sessionStore.analyzeFile(file);
	}

	function handlePickFood(food: FoodItem, source: 'vision' | 'manual' = 'manual', confidence?: number) {
		sessionStore.pickFood(food, source, confidence);
	}

	function handleAddEntry(entry: MealEntry, options?: { stayOnStep?: boolean }) {
		mealStore.add(entry);
		const unit = settingsStore.unitMode;
		const val = unit === 'BE' ? entry.be : entry.ke;
		showToast(`${entry.name} (${formatDecimalDe(val)} ${unit}) hinzugefügt`);
		if (!options?.stayOnStep) {
			sessionStore.reset();
		}
	}
</script>

<svelte:head>
	<title>Broteinheiten</title>
</svelte:head>

{#if sessionStore.step === 'capture'}
	<CameraStep
		onOpenBrowse={openBrowse}
		onAnalyzeFile={handleAnalyzeFile}
		onPickFood={handlePickFood}
	/>
{:else if sessionStore.step === 'suggestions'}
	<SuggestionsStep
		fileName={currentFileName}
		onOpenBrowse={openBrowse}
		onPickFood={handlePickFood}
		onBack={() => sessionStore.reset()}
	/>
{:else if sessionStore.step === 'confirm' && sessionStore.selectedSubject}
	<ConfirmStep
		subject={sessionStore.selectedSubject}
		onAddEntry={handleAddEntry}
		onNewPhoto={() => sessionStore.reset()}
		onBack={() => sessionStore.backToSuggestions()}
	/>
{/if}

<BrowseSheet
	open={browseOpen}
	initialTab={browseInitialTab}
	onClose={() => (browseOpen = false)}
	onPickFood={(food) => handlePickFood(food, 'manual')}
/>

{#if toastMessage}
	<div class="toast" role="status" aria-live="polite">{toastMessage}</div>
{/if}

<style>
	.toast {
		position: fixed;
		left: 50%;
		bottom: calc(78px + env(safe-area-inset-bottom, 0px));
		transform: translateX(-50%);
		z-index: 50;
		max-width: calc(100vw - 36px);
		padding: 10px 16px;
		border-radius: var(--radius-pill);
		background: rgba(20, 22, 24, 0.92);
		color: #ffffff;
		font-size: 0.86rem;
		font-weight: 600;
		box-shadow: 0 6px 20px rgba(20, 22, 24, 0.22);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		pointer-events: none;
	}
</style>
