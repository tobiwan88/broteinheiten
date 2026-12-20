<script lang="ts">
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { UnitMode } from '#lib/types/index.ts';

	interface Props {
		onUploadFile: (file: File) => void;
		onOpenLab: () => void;
		hidden?: boolean;
	}

	const UNIT_OPTIONS: readonly UnitMode[] = ['BE', 'KE'];

	let { onUploadFile, onOpenLab, hidden = false }: Props = $props();

	let fileInputEl = $state<HTMLInputElement | null>(null);

	function handleFileChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		input.value = '';
		onUploadFile(file);
	}
</script>

<header class={['top-overlay', hidden && 'is-hidden']} aria-hidden={hidden}>
	<div class="top-glass-bar">
		<div class="unit-slot">
			<div class="unit-toggle" role="radiogroup" aria-label="Einheit wählen">
				{#each UNIT_OPTIONS as unit (unit)}
					<button
						type="button"
						role="radio"
						class="unit-btn tabular"
						aria-checked={settingsStore.unitMode === unit}
						tabindex={hidden ? -1 : 0}
						onclick={() => settingsStore.setUnitMode(unit)}
					>
						{unit}
					</button>
				{/each}
			</div>
		</div>

		<span class="top-title">Broteinheiten</span>

		<div class="actions-slot">
			<button
				type="button"
				class="glass-icon-btn"
				aria-label="Foto aus Mediathek wählen"
				tabindex={hidden ? -1 : 0}
				onclick={() => fileInputEl?.click()}
			>
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<rect x="3.5" y="4.5" width="17" height="15" rx="3" />
					<circle cx="9" cy="9.5" r="1.5" />
					<path d="m20.5 15.5-4.4-4.4a1.5 1.5 0 0 0-2.1 0L7 18.5" />
				</svg>
			</button>

			<button
				type="button"
				class="glass-icon-btn"
				aria-label="Labor öffnen"
				tabindex={hidden ? -1 : 0}
				onclick={onOpenLab}
			>
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M9.5 4.5h5" />
					<path d="M10.5 4.5v4.8l-4.6 8.1A1.8 1.8 0 0 0 7.5 20h9a1.8 1.8 0 0 0 1.6-2.6l-4.6-8.1V4.5" />
					<path d="M8.4 14.5h7.2" />
				</svg>
			</button>
		</div>
	</div>

	<input
		bind:this={fileInputEl}
		class="sr-only"
		type="file"
		accept="image/*"
		aria-label="Foto aus Mediathek wählen"
		tabindex="-1"
		onchange={handleFileChange}
	/>
</header>

<style>
	.top-overlay {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 30;
		padding: max(12px, env(safe-area-inset-top)) 14px 0;
		pointer-events: none;
		transition: opacity 220ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.top-overlay.is-hidden {
		opacity: 0;
		transform: translateY(-10px);
	}

	.top-glass-bar {
		pointer-events: auto;
		max-width: 520px;
		margin: 0 auto;
		min-height: 48px;
		padding: 5px 6px;
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 8px;
		border-radius: var(--radius-pill);
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		color: #ffffff;
	}

	.top-overlay.is-hidden .top-glass-bar {
		pointer-events: none;
	}

	.unit-slot {
		display: flex;
		align-items: center;
		justify-self: start;
	}

	.unit-toggle {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 2px;
		border-radius: var(--radius-pill);
		background: rgba(255, 255, 255, 0.08);
	}

	.unit-btn {
		min-width: 34px;
		min-height: 32px;
		padding: 0 9px;
		border-radius: var(--radius-pill);
		font-size: 0.78rem;
		font-weight: 600;
		letter-spacing: 0.01em;
		color: rgba(255, 255, 255, 0.72);
		transition: background-color 140ms ease, color 140ms ease;
	}

	.unit-btn[aria-checked='true'] {
		background: var(--glass-bg-active);
		color: #ffffff;
	}

	.top-title {
		justify-self: center;
		font-size: 0.94rem;
		font-weight: 600;
		letter-spacing: -0.01em;
		color: rgba(255, 255, 255, 0.96);
		white-space: nowrap;
	}

	.actions-slot {
		display: flex;
		align-items: center;
		gap: 6px;
		justify-self: end;
	}

	.glass-icon-btn {
		width: 36px;
		height: 36px;
		border-radius: var(--radius-pill);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: rgba(255, 255, 255, 0.92);
		background: rgba(255, 255, 255, 0.08);
		transition: background-color 140ms ease, transform 90ms ease;
	}

	.glass-icon-btn:hover {
		background: rgba(255, 255, 255, 0.16);
	}

	.glass-icon-btn:active {
		background: var(--glass-bg-active);
		transform: scale(0.94);
	}

	.glass-icon-btn:focus-visible,
	.unit-btn:focus-visible {
		outline: 2px solid rgba(255, 255, 255, 0.9);
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.top-overlay,
		.unit-btn,
		.glass-icon-btn {
			transition: none;
		}
	}
</style>
