<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import type { HTMLFormAttributes } from 'svelte/elements';
	import { t } from '#lib/state/i18n.ts';

	interface Props extends Omit<HTMLFormAttributes, 'onsubmit'> {
		children: Snippet;
		preview?: string | null;
		error?: string | null;
		submitLabel?: string;
		onSubmit: () => void;
		onCancel: () => void;
	}

	let {
		children,
		preview,
		error,
		submitLabel = t('Speichern'),
		onSubmit,
		onCancel,
		...rest
	}: Props = $props();

	let formEl = $state<HTMLFormElement | null>(null);

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		onSubmit();
		await tick();
		formEl?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}
</script>

<form
	{...rest}
	bind:this={formEl}
	novalidate
	onsubmit={handleSubmit}
	onkeydown={(event) => {
		if (event.key !== 'Escape') return;
		// Closes the form only, not the sheet around it.
		event.stopPropagation();
		onCancel();
	}}
>
	{@render children()}
	{#if preview}
		<p class="preview tabular">{preview}</p>
	{/if}
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	<div class="actions">
		<button type="button" class="cancel" onclick={onCancel}>{t('Abbrechen')}</button>
		<button type="submit" class="submit">{submitLabel}</button>
	</div>
</form>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 10px;
		width: 100%;
		padding: 14px;
		border-radius: 16px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
	}

	.preview,
	.error {
		font-size: 0.84rem;
		font-weight: 600;
	}

	.preview {
		color: var(--accent-strong);
	}

	.error {
		color: var(--danger);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
	}

	button {
		min-height: 44px;
		padding: 0 16px;
		border-radius: 12px;
		font-size: 0.88rem;
		font-weight: 600;
	}

	.cancel {
		color: var(--sheet-text-muted);
	}

	.submit {
		background: var(--accent);
		color: var(--accent-text);
	}
</style>
