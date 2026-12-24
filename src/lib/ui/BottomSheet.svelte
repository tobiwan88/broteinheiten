<script module lang="ts">
	const activeCloseHandlers: Array<() => void> = [];

	function handleGlobalKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		const top = activeCloseHandlers[activeCloseHandlers.length - 1];
		if (!top) return;
		event.preventDefault();
		top();
	}

	function registerCloseHandler(handler: () => void): () => void {
		if (activeCloseHandlers.length === 0) {
			window.addEventListener('keydown', handleGlobalKeydown);
		}
		activeCloseHandlers.push(handler);
		return () => {
			const idx = activeCloseHandlers.lastIndexOf(handler);
			if (idx !== -1) {
				activeCloseHandlers.splice(idx, 1);
			}
			if (activeCloseHandlers.length === 0) {
				window.removeEventListener('keydown', handleGlobalKeydown);
			}
		};
	}
</script>

<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import X from 'lucide-svelte/icons/x';
	import type { Snippet } from 'svelte';

	interface Props {
		open?: boolean;
		variant?: 'modal' | 'docked';
		label: string;
		title?: string;
		subtitle?: string;
		maxHeight?: string;
		height?: string;
		closeLabel?: string;
		/** Drops the visible title on small phones, e.g. while searching */
		compactTitle?: boolean;
		onClose?: () => void;
		header?: Snippet;
		children: Snippet;
		footer?: Snippet;
	}

	let {
		open = true,
		variant = 'modal',
		label,
		title,
		subtitle,
		maxHeight,
		height,
		closeLabel,
		compactTitle = false,
		onClose,
		header,
		children,
		footer,
	}: Props = $props();

	let resolvedCloseLabel = $derived(closeLabel ?? (settingsStore.language === 'de' ? `${title ?? label} schließen` : t('Schließen')));

	$effect(() => {
		if (!open || !onClose) return;
		const handler = () => onClose?.();
		return registerCloseHandler(handler);
	});

	/** Moves focus into a modal and hands it back to the opener on close. */
	function holdFocus(node: HTMLElement) {
		const opener = document.activeElement;
		if (!node.contains(opener)) node.focus({ preventScroll: true });
		return () => {
			const active = document.activeElement;
			if (active !== document.body && !node.contains(active)) return;
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
		};
	}
</script>

{#snippet sheetContent()}
	<div class="bs-handle" aria-hidden="true"></div>

	{#if header}
		<header class="bs-header bs-header-custom">
			{@render header()}
		</header>
	{:else if title || onClose}
		<header class={['bs-header', variant === 'modal' && 'bs-header-bordered', compactTitle && 'bs-header-compact']}>
			<div class="bs-heading-wrap">
				{#if title}
					<h2 class={['bs-title', variant === 'docked' && 'bs-title-docked']}>{title}</h2>
				{/if}
				{#if subtitle}
					<p class="bs-subtitle">{subtitle}</p>
				{/if}
			</div>
			{#if onClose}
				<button
					type="button"
					class="bs-close"
					aria-label={resolvedCloseLabel}
					onclick={onClose}
				>
					<X size={18} aria-hidden="true" />
				</button>
			{/if}
		</header>
	{/if}

	<div class="bs-body">
		{@render children()}
	</div>

	{#if footer}
		<footer class="bs-footer">
			{@render footer()}
		</footer>
	{/if}
{/snippet}

{#if open}
	{#if variant === 'modal'}
		<div
			class="bs-backdrop"
			role="presentation"
			onclick={(e) => {
				if (e.target === e.currentTarget) onClose?.();
			}}
		>
			<div
				class="bs-sheet bs-modal"
				role="dialog"
				aria-modal="true"
				tabindex="-1"
				{@attach holdFocus}
				aria-label={label}
				style:max-height={maxHeight}
				style:height={height}
			>
				{@render sheetContent()}
			</div>
		</div>
	{:else}
		<section
			class="bs-sheet bs-docked"
			aria-label={label}
			style:max-height={maxHeight}
			style:height={height}
		>
			{@render sheetContent()}
		</section>
	{/if}
{/if}

<style>
	.bs-backdrop {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		background: rgba(12, 14, 15, 0.34);
		backdrop-filter: blur(4px);
		-webkit-backdrop-filter: blur(4px);
		animation: bsFadeIn 180ms ease-out;
	}

	.bs-sheet {
		width: 100%;
		max-width: 560px;
		max-height: min(88dvh, 760px);
		display: flex;
		flex-direction: column;
		background: var(--sheet-bg, #f6f5f1);
		color: var(--sheet-text, #1b2326);
		border-radius: var(--radius-sheet, 28px) var(--radius-sheet, 28px) 0 0;
		box-shadow: var(--shadow-sheet, 0 -10px 40px rgba(0, 0, 0, 0.22));
		padding-bottom: env(safe-area-inset-bottom, 0px);
		overflow: hidden;
		overflow-wrap: break-word;
		animation: bsSlideUp 240ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.bs-modal {
		max-width: 600px;
		outline: none;
	}

	.bs-docked {
		position: fixed;
		inset: auto 0 0 0;
		z-index: 40;
		margin: 0 auto;
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		box-shadow: 0 -10px 36px rgba(27, 35, 38, 0.16);
	}

	.bs-handle {
		width: 38px;
		height: 4px;
		margin: 10px auto 4px;
		border-radius: var(--radius-pill, 999px);
		background: rgba(27, 35, 38, 0.16);
		flex-shrink: 0;
	}

	.bs-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 6px 20px 12px;
		flex-shrink: 0;
	}

	.bs-header-bordered {
		padding-top: 10px;
		border-bottom: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
	}

	.bs-header-custom {
		padding-bottom: 10px;
	}

	.bs-heading-wrap {
		min-width: 0;
		flex: 1;
	}

	.bs-title {
		font-size: 1.08rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--sheet-text, #1b2326);
		line-height: 1.2;
	}

	.bs-title-docked {
		font-size: 1.32rem;
		letter-spacing: -0.025em;
	}

	.bs-subtitle {
		margin-top: 2px;
		font-size: 0.84rem;
		color: var(--sheet-text-muted, #5c6669);
	}

	.bs-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		border-radius: var(--radius-pill, 999px);
		background: var(--sheet-surface, #eceae4);
		color: var(--sheet-text, #1b2326);
		flex-shrink: 0;
	}

	.bs-close:hover {
		background: rgba(27, 35, 38, 0.12);
	}

	.bs-body {
		flex: 1;
		overflow-y: auto;
		-webkit-overflow-scrolling: touch;
		padding: 12px 20px 20px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.bs-footer {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 20px 16px;
		border-top: 1px solid var(--sheet-hairline, rgba(27, 35, 38, 0.08));
		background: var(--sheet-bg, #f6f5f1);
		flex-shrink: 0;
	}

	/* Small phones: room for the content */
	@media (max-height: 640px) {
		.bs-handle {
			margin: 6px auto 0;
		}

		.bs-header {
			padding: 4px 20px;
		}

		.bs-header-compact .bs-title {
			visibility: hidden;
			height: 0;
		}

		.bs-body {
			padding: 8px 20px 12px;
			gap: 10px;
		}

		.bs-footer {
			gap: 2px;
			padding: 8px 20px;
		}
	}

	@media (min-width: 640px) {
		.bs-backdrop {
			align-items: center;
			padding: 24px;
		}

		.bs-sheet {
			border-radius: var(--radius-sheet, 28px);
			max-height: min(86dvh, 760px);
		}

		.bs-docked {
			bottom: 16px;
			border-top: 0;
		}

		.bs-handle {
			display: none;
		}
	}

	@keyframes bsFadeIn {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes bsSlideUp {
		from {
			transform: translateY(24px);
			opacity: 0.92;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.bs-backdrop,
		.bs-sheet {
			animation: none;
		}
	}
</style>
