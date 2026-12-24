import { calculateUnits } from '../core/be/calculator.ts';
import { getMealTotals, isEstimatedEntry } from '../core/meal/entry.ts';
import type { AmountUnit, MealEntry } from '../types/index.ts';
import { isCustomFoodId } from './customFoods.svelte.ts';
import { decimal, foodName, t } from './i18n.ts';
import { settingsStore } from './settings.svelte.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

function capitalize(text: string): string {
	return text.charAt(0).toLocaleUpperCase(settingsStore.language) + text.slice(1);
}

/** Product names and names typed by the user stay as they are; catalog names are translated. */
export function entryName(entry: MealEntry): string {
	if (entry.source === 'barcode' || isCustomFoodId(entry.foodId)) return entry.name;
	return entry.source === 'carbs' ? capitalize(t(entry.name)) : foodName(entry.name, entry.nameEn);
}

/** An amount without needless decimals, e.g. "330" or "12,5". */
export function formatAmount(value: number): string {
	return value.toLocaleString(settingsStore.language, { maximumFractionDigits: 1 });
}

/** The same number in a form the user can edit and `parseAmount` reads back. */
export function amountInput(value: number): string {
	return value.toLocaleString(settingsStore.language, { maximumFractionDigits: 2, useGrouping: false });
}

/** E.g. "2,9 BE" in the selected unit, or "~2,9 BE" when based on portion sizes. */
export function formatUnits(carbsGrams: number, estimated = false): string {
	return `${estimated ? '~' : ''}${decimal(calculateUnits(carbsGrams, settingsStore.unitMode))} ${settingsStore.unitMode}`;
}

/** E.g. "10,6 g KH / 100 ml". */
export function formatCarbsPer100(khPer100g: number, unit: AmountUnit): string {
	return `${decimal(khPer100g)} ${t('g')} ${t('KH')} / 100 ${t(unit)}`;
}

export function formatMealUnits(entries: readonly MealEntry[]): string {
	return formatUnits(getMealTotals(entries).carbsGrams, entries.some(isEstimatedEntry));
}

/** E.g. "50 g · 24,5 g KH", or "50 g · ~24,5 g KH" for a portion size; for direct carbs the amount already is the carbs. */
export function formatEntryAmount(entry: MealEntry): string {
	const carbs = `${isEstimatedEntry(entry) ? '~' : ''}${decimal(entry.carbsGrams)} ${t('g')} ${t('KH')}`;
	return entry.source === 'carbs' ? carbs : `${formatAmount(entry.grams)} ${t(entry.unit ?? 'g')} · ${carbs}`;
}

export function formatTime(date: Date): string {
	return date.toLocaleTimeString(settingsStore.language, { hour: '2-digit', minute: '2-digit' });
}

/** "Heute, 12:30", "Gestern, 19:05" or "Mo., 21. Dez., 19:05". */
export function formatMealDate(value: string | number, now = new Date()): string {
	const { language } = settingsStore;
	const date = new Date(value);
	const days = Math.round(
		(new Date(date).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY_MS
	);
	const day =
		days === 0 || days === -1
			? capitalize(new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(days, 'day'))
			: date.toLocaleDateString(language, {
					weekday: 'short',
					day: 'numeric',
					month: 'short',
					...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
				});
	return `${day}, ${formatTime(date)}`;
}
