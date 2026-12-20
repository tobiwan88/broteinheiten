<script lang="ts">
	import { onMount } from 'svelte';
	import Activity from 'lucide-svelte/icons/activity';
	import UtensilsCrossed from 'lucide-svelte/icons/utensils-crossed';
	import { formatDecimalDe } from '#lib/core/be/calculator.ts';
	import { initVitalsObserver } from '#lib/core/observability/vitals.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import MealSheet from '#lib/ui/MealSheet.svelte';
	import ObservabilitySheet from '#lib/ui/ObservabilitySheet.svelte';
	import '../app.css';

	let { children } = $props();

	let mealOpen = $state(false);
	let labOpen = $state(false);

	let unitMode = $derived(settingsStore.unitMode);
	let mealTotalUnits = $derived(unitMode === 'BE' ? mealStore.totalBe : mealStore.totalKe);
	let partLabel = $derived(mealStore.count === 1 ? '1 Teil' : `${mealStore.count} Teile`);

	onMount(() => {
		initVitalsObserver();
		void sessionStore.checkCrashMarker();
	});
</script>

<div class={['app-shell', mealStore.count > 0 && 'has-meal-bar']}>
	<header class="app-header">
		<div class="header-inner">
			<button type="button" class="brand-btn" onclick={() => sessionStore.reset()}>
				Broteinheiten
			</button>

			<div class="header-actions">
				<div class="segmented unit-segmented" role="radiogroup" aria-label="Einheit wählen">
					<button
						type="button"
						role="radio"
						class="segmented-item"
						aria-checked={unitMode === 'BE'}
						onclick={() => settingsStore.setUnitMode('BE')}
					>
						BE
					</button>
					<button
						type="button"
						role="radio"
						class="segmented-item"
						aria-checked={unitMode === 'KE'}
						onclick={() => settingsStore.setUnitMode('KE')}
					>
						KE
					</button>
				</div>

				<button
					type="button"
					class="lab-btn"
					aria-label="Labor und Diagnose öffnen"
					onclick={() => (labOpen = true)}
				>
					<Activity size={15} />
					<span>Labor</span>
				</button>
			</div>
		</div>
	</header>

	<main class="app-main">
		{@render children()}
	</main>

	{#if mealStore.count > 0}
		<div class="meal-bar-wrap">
			<button type="button" class="meal-bar" onclick={() => (mealOpen = true)}>
				<span class="meal-bar-left">
					<UtensilsCrossed size={16} />
					<span>Mahlzeit</span>
				</span>
				<span class="meal-bar-right tabular">
					<strong>{formatDecimalDe(mealTotalUnits)} {unitMode}</strong>
					<span aria-hidden="true">·</span>
					<span>{partLabel}</span>
				</span>
			</button>
		</div>
	{/if}
</div>

<MealSheet open={mealOpen} onClose={() => (mealOpen = false)} />
<ObservabilitySheet open={labOpen} onClose={() => (labOpen = false)} />

<style>
	.app-shell {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
	}

	.app-header {
		position: sticky;
		top: 0;
		z-index: 30;
		background: rgba(248, 247, 244, 0.88);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		border-bottom: 1px solid var(--border);
		padding-top: env(safe-area-inset-top, 0px);
	}

	.header-inner {
		max-width: 560px;
		margin: 0 auto;
		height: 56px;
		padding: 0 18px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.brand-btn {
		font-size: 1.06rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		color: var(--ink);
		white-space: nowrap;
	}

	.header-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.unit-segmented .segmented-item {
		min-height: 28px;
		padding: 0 10px;
		font-size: 0.78rem;
	}

	.lab-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 34px;
		padding: 0 10px;
		border-radius: var(--radius-pill);
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--muted);
		font-size: 0.8rem;
		font-weight: 600;
		white-space: nowrap;
	}

	.lab-btn:hover {
		color: var(--ink);
		border-color: var(--border-strong);
	}

	.app-main {
		width: 100%;
		max-width: 560px;
		margin: 0 auto;
		padding: 18px 18px calc(32px + env(safe-area-inset-bottom, 0px));
		flex: 1;
	}

	.app-shell.has-meal-bar .app-main {
		padding-bottom: calc(96px + env(safe-area-inset-bottom, 0px));
	}

	.meal-bar-wrap {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 40;
		padding: 10px 18px calc(12px + env(safe-area-inset-bottom, 0px));
		pointer-events: none;
	}

	.meal-bar {
		pointer-events: auto;
		width: 100%;
		max-width: 524px;
		min-height: 52px;
		margin: 0 auto;
		padding: 0 18px;
		border-radius: var(--radius-md);
		background: var(--ink);
		color: #ffffff;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		font-size: 0.92rem;
		box-shadow: 0 6px 22px rgba(20, 22, 24, 0.22);
		transition: transform 90ms ease;
	}

	.meal-bar:active {
		transform: scale(0.985);
	}

	.meal-bar-left {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
	}

	.meal-bar-right {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.9rem;
		opacity: 0.92;
	}
</style>
