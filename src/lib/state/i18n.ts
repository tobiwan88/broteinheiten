import { round1 } from '../core/be/calculator.ts';
import { settingsStore } from './settings.svelte.ts';
import { messages } from './messages.ts';

export function t(source: string): string {
	const language = settingsStore.language;
	if (language === 'de' || !Object.hasOwn(messages, source)) return source;
	return messages[source]?.[language === 'en' ? 0 : 1] ?? source;
}

/** A catalog name in the current language; official English names stand in for missing translations. */
export function foodName(name: string, nameEn?: string): string {
	const translated = t(name);
	return translated === name && settingsStore.language !== 'de' ? (nameEn ?? name) : translated;
}

export function progressText(message: string) {
	for (const prefix of ['Erkennung wird vorbereitet…', 'Lese Text…']) {
		if (message.startsWith(prefix)) return t(prefix) + message.slice(prefix.length);
	}
	return t(message);
}

export function decimal(value: number, digits = 1) {
	// Same rounding as the calculator: toLocaleString alone would show 33.15 as 33.1
	return (digits === 1 ? round1(value) : value).toLocaleString(settingsStore.language, {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	});
}

export function itemCount(count: number) {
	const language = settingsStore.language;
	const form = new Intl.PluralRules(language).select(count);
	if (language === 'ru') return count + ' ' + (form === 'one' ? 'позиция' : form === 'few' ? 'позиции' : 'позиций');
	if (language === 'en') return count + (form === 'one' ? ' item' : ' items');
	return count + (form === 'one' ? ' Teil' : ' Teile');
}
