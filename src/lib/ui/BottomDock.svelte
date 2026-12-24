<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import Camera from 'lucide-svelte/icons/camera';
	import Search from 'lucide-svelte/icons/search';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		cameraReady: boolean;
		/** The shutter takes a photo of a nutrition table */
		labelMode?: boolean;
		onOpenDrinks: () => void;
		onCapture: () => void;
		onOpenSearch: () => void;
		onFallbackUpload: () => void;
		hidden?: boolean;
	}

	let {
		cameraReady,
		labelMode = false,
		onOpenDrinks,
		onCapture,
		onOpenSearch,
		onFallbackUpload,
		hidden = false,
	}: Props = $props();

	function handleLabelScanClick() {
		if (cameraReady) {
			onCapture();
		} else {
			onFallbackUpload();
		}
	}
</script>

<nav
	class={['bottom-dock', hidden && 'is-hidden']}
	aria-label={t('Schnellaktionen')}
	aria-hidden={hidden}
>
	<div class="dock-inner">
		<button
			type="button"
			class="dock-side-action dock-left"
			tabindex={hidden ? -1 : 0}
			onclick={onOpenDrinks}
		>
			<span class="dock-glass-circle" aria-hidden="true">
				<FoodIcon kind="drink" size={21} />
			</span>
			<span class="dock-label">{t('Getränk')}</span>
		</button>

		<button
			type="button"
			class="dock-side-action dock-center"
			aria-label={t(labelMode ? 'Nährwerttabelle aufnehmen' : 'Etikett oder Barcode scannen')}
			tabindex={hidden ? -1 : 0}
			onclick={handleLabelScanClick}
		>
			<span class="dock-glass-circle" aria-hidden="true">
				{#if labelMode}
					<Camera size={21} strokeWidth={1.5} />
				{:else}
					<FoodIcon kind="barcode" size={20} />
				{/if}
			</span>
			<span class="dock-label">{t(labelMode ? 'Aufnehmen' : 'Etikett')}</span>
		</button>

		<button
			type="button"
			class="dock-side-action dock-right"
			tabindex={hidden ? -1 : 0}
			onclick={onOpenSearch}
		>
			<span class="dock-glass-circle" aria-hidden="true">
				<Search size={20} strokeWidth={1.5} />
			</span>
			<span class="dock-label">{t('Suche')}</span>
		</button>
	</div>
</nav>

<style>
	.bottom-dock {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 30;
		padding: 0 24px max(18px, env(safe-area-inset-bottom));
		pointer-events: none;
		transition: opacity 220ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.bottom-dock.is-hidden {
		opacity: 0;
		transform: translateY(16px);
	}

	.dock-inner {
		max-width: 340px;
		margin: 0 auto;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		align-items: end;
		gap: 12px;
	}

	.dock-side-action {
		pointer-events: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		color: #ffffff;
	}

	.bottom-dock.is-hidden .dock-side-action {
		pointer-events: none;
	}

	.dock-left {
		justify-self: start;
	}

	.dock-center {
		justify-self: center;
	}

	.dock-right {
		justify-self: end;
	}

	.dock-glass-circle {
		width: 50px;
		height: 50px;
		border-radius: var(--radius-pill);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		backdrop-filter: var(--glass-blur);
		-webkit-backdrop-filter: var(--glass-blur);
		color: rgba(255, 255, 255, 0.94);
		transition: background-color 140ms ease, transform 100ms ease;
	}

	.dock-side-action:hover .dock-glass-circle {
		background: rgba(255, 255, 255, 0.16);
	}

	.dock-side-action:active .dock-glass-circle {
		background: var(--glass-bg-active);
		transform: scale(0.94);
	}

	.dock-label {
		font-size: 0.72rem;
		font-weight: 500;
		letter-spacing: -0.005em;
		color: rgba(255, 255, 255, 0.9);
		text-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
		text-align: center;
	}

	.dock-side-action:focus-visible {
		outline: 2px solid rgba(255, 255, 255, 0.92);
		outline-offset: 4px;
		border-radius: var(--radius-pill);
	}

	@media (prefers-reduced-motion: reduce) {
		.bottom-dock,
		.dock-glass-circle {
			transition: none;
		}
	}
</style>
