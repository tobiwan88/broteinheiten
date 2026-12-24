<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import ImageIcon from 'lucide-svelte/icons/image';
	import Settings from 'lucide-svelte/icons/settings';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { UnitMode } from '#lib/types/index.ts';

	interface Props {
		onUploadFile: (file: File) => void;
		onOpenPreferences: () => void;
		hidden?: boolean;
	}

	const UNIT_OPTIONS: readonly UnitMode[] = ['BE', 'KE'];

	let { onUploadFile, onOpenPreferences, hidden = false }: Props = $props();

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
			<div class="unit-toggle" role="radiogroup" aria-label={t('Einheit wählen')}>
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
				aria-label={t('Einstellungen')}
				aria-haspopup="dialog"
				tabindex={hidden ? -1 : 0}
				onclick={onOpenPreferences}
			>
				<Settings size={20} strokeWidth={1.5} aria-hidden="true" />
			</button>
			<button
				type="button"
				class="glass-icon-btn"
				aria-label={t('Foto aus Mediathek wählen')}
				tabindex={hidden ? -1 : 0}
				onclick={() => fileInputEl?.click()}
			>
				<ImageIcon size={20} strokeWidth={1.5} aria-hidden="true" />
			</button>
		</div>
	</div>

	<input
		bind:this={fileInputEl}
		class="sr-only"
		type="file"
		accept="image/*"
		aria-label={t('Foto aus Mediathek wählen')}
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
		container-type: inline-size;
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
		padding: 4px;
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
		border-radius: var(--radius-pill);
		background: rgba(255, 255, 255, 0.08);
	}

	.unit-btn {
		min-width: 44px;
		min-height: 44px;
		padding: 0 9px;
		border-radius: var(--radius-pill);
		font-size: 0.84rem;
		font-weight: 600;
		letter-spacing: 0.01em;
		color: rgba(255, 255, 255, 0.86);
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
		width: 44px;
		height: 44px;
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

	/* rem follows the user's text size: large text hides the title, never the controls */
	@container (width < 21.5rem) {
		.top-title { display: none; }
		.actions-slot { grid-column: 3; }
	}

	@media (prefers-reduced-motion: reduce) {
		.top-overlay,
		.unit-btn,
		.glass-icon-btn {
			transition: none;
		}
	}
</style>
