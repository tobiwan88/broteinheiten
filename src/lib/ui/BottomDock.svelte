<script lang="ts">
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		cameraReady: boolean;
		onOpenDrinks: () => void;
		onCapture: () => void;
		onOpenSearch: () => void;
		onFallbackUpload: () => void;
		hidden?: boolean;
	}

	let {
		cameraReady,
		onOpenDrinks,
		onCapture,
		onOpenSearch,
		onFallbackUpload,
		hidden = false,
	}: Props = $props();

	function handleShutterClick() {
		if (cameraReady) {
			onCapture();
		} else {
			onFallbackUpload();
		}
	}
</script>

<nav
	class={['bottom-dock', hidden && 'is-hidden']}
	aria-label="Schnellaktionen"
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
			<span class="dock-label">Getränk</span>
		</button>

		<button
			type="button"
			class={['shutter-btn', !cameraReady && 'is-fallback']}
			aria-label="Auslösen & prüfen"
			tabindex={hidden ? -1 : 0}
			onclick={handleShutterClick}
		>
			<span class="shutter-core" aria-hidden="true"></span>
		</button>

		<button
			type="button"
			class="dock-side-action dock-right"
			tabindex={hidden ? -1 : 0}
			onclick={onOpenSearch}
		>
			<span class="dock-glass-circle" aria-hidden="true">
				<svg
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<circle cx="11" cy="11" r="6.5" />
					<path d="m16 16 4 4" />
				</svg>
			</span>
			<span class="dock-label">Suche / BLS</span>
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
		max-width: 380px;
		margin: 0 auto;
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: end;
		gap: 16px;
	}

	.dock-side-action {
		pointer-events: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		color: #ffffff;
	}

	.bottom-dock.is-hidden .dock-side-action,
	.bottom-dock.is-hidden .shutter-btn {
		pointer-events: none;
	}

	.dock-left {
		justify-self: start;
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
		white-space: nowrap;
	}

	.shutter-btn {
		pointer-events: auto;
		width: 74px;
		height: 74px;
		margin-bottom: 14px;
		border-radius: var(--radius-pill);
		border: 3px solid rgba(255, 255, 255, 0.8);
		background: rgba(24, 24, 24, 0.24);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: transform 100ms ease, border-color 140ms ease;
	}

	.shutter-core {
		width: 62px;
		height: 62px;
		border-radius: var(--radius-pill);
		background: #ffffff;
		transition: transform 100ms ease, opacity 140ms ease;
	}

	.shutter-btn.is-fallback .shutter-core {
		opacity: 0.92;
	}

	.shutter-btn:active .shutter-core {
		transform: scale(0.91);
	}

	.shutter-btn:active {
		transform: scale(0.97);
	}

	.shutter-btn:focus-visible,
	.dock-side-action:focus-visible {
		outline: 2px solid rgba(255, 255, 255, 0.92);
		outline-offset: 4px;
		border-radius: var(--radius-pill);
	}

	@media (prefers-reduced-motion: reduce) {
		.bottom-dock,
		.dock-glass-circle,
		.shutter-btn,
		.shutter-core {
			transition: none;
		}
	}
</style>
