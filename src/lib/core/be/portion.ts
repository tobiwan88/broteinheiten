import type { AmountUnit, ConfirmationSubject, FoodPortion } from '../../types/index.ts';
import { MAX_AMOUNT, parseAmount, type AmountLocale } from './amount.ts';
import { getDefaultPortion, round1 } from './calculator.ts';
import { isBlsFoodId } from '../catalog/bls.ts';

const MIN_AMOUNT = 0.1;

/** Offered when a label states no serving size: plain amounts, none of them preselected. */
const NEUTRAL_AMOUNTS = [50, 100, 200];

/** Without a label the option is a plain amount, not a claim about a typical portion. */
export interface PortionOption {
	label?: FoodPortion['label'];
	grams: number;
}

/** Where the current amount comes from, so the UI can say how far to trust it. */
export type AmountOrigin = 'standard' | 'typical' | 'own' | 'label' | 'barcode' | 'user' | 'none';

export function getAmountUnit(subject: ConfirmationSubject): AmountUnit {
	return (subject.kind === 'food' ? subject.food.isLiquid : subject.isLiquid) ? 'ml' : 'g';
}

/** The stated serving size. Ignored when its unit differs from the one the carbs refer to. */
function getServing(subject: ConfirmationSubject): number | null {
	if (subject.kind === 'food') return null;
	// Data that contradicts itself cannot be trusted for the amount either
	if (subject.implausible) return null;
	const { servingGrams, servingUnit } = subject;
	if (servingUnit && servingUnit !== getAmountUnit(subject)) return null;
	if (!servingGrams || !(servingGrams >= MIN_AMOUNT && servingGrams <= MAX_AMOUNT)) return null;
	return round1(servingGrams);
}

/** Tiny portions can round to the same amount; the later, more usual size wins. */
function withoutRepeats(options: readonly PortionOption[]): PortionOption[] {
	return options.filter(({ grams }, i) => !options.slice(i + 1).some((later) => later.grams === grams));
}

function getStatedOptions(subject: ConfirmationSubject): PortionOption[] {
	if (subject.kind === 'food') return withoutRepeats(subject.food.portions);
	const serving = getServing(subject);
	if (serving === null) return NEUTRAL_AMOUNTS.map((grams) => ({ grams }));
	return withoutRepeats([
		{ label: '½ Portion', grams: round1(serving / 2) },
		{ label: '1 Portion', grams: serving },
		{ label: '2 Portionen', grams: serving * 2 },
	]).filter(({ grams }) => grams >= MIN_AMOUNT && grams <= MAX_AMOUNT);
}

/** The amounts to pick from, plus the user's own one if it is not among them. */
export function getPortionOptions(
	subject: ConfirmationSubject,
	ownAmount?: number
): PortionOption[] {
	const options = getStatedOptions(subject);
	if (ownAmount === undefined || options.some(({ grams }) => grams === ownAmount)) return options;
	return [...options, { label: 'Eigene', grams: ownAmount }];
}

/** The preselected amount. Null when nothing is known and the user has to choose. */
export function getDefaultAmount(subject: ConfirmationSubject, ownAmount?: number): number | null {
	if (subject.kind === 'food') return getDefaultPortion(subject.food, ownAmount).grams;
	return ownAmount ?? getServing(subject);
}

export function getAmountOrigin(
	subject: ConfirmationSubject,
	amount: number | null,
	ownAmount?: number
): AmountOrigin {
	if (amount === null) return 'none';
	if (amount === ownAmount) return 'own';
	const stated = getStatedOptions(subject).some(({ label, grams }) => label && grams === amount);
	if (!stated) return 'user';
	// BLS entries only have the usual sizes of similar foods
	if (subject.kind === 'food') return isBlsFoodId(subject.food.id) ? 'typical' : 'standard';
	return subject.source === 'barcode' ? 'barcode' : 'label';
}

export interface AmountScale {
	step: number;
	max: number;
}

/** Slider and stepper range. Larger amounts can still be typed. */
export function getAmountScale(options: readonly PortionOption[], unit: AmountUnit): AmountScale {
	const amounts = options.map(({ grams }) => grams);
	const largest = Math.max(...amounts);
	const step = unit === 'ml' ? 10 : largest <= 50 ? 1 : 5;
	return { step, max: Math.min(MAX_AMOUNT, Math.ceil((largest * 2) / 10) * 10) };
}

/** One step up or down, never below one step or above the limit. */
export function stepAmount(amount: number | null, delta: number): number {
	const next = round1((amount ?? 0) + delta);
	return Math.min(MAX_AMOUNT, Math.max(Math.abs(delta), next));
}

export function parsePortionAmount(raw: string, locale: AmountLocale): number | null {
	return parseAmount(raw, { locale, min: MIN_AMOUNT, max: MAX_AMOUNT });
}

/** Text for an input; `parsePortionAmount` reads it back unchanged. */
export function formatAmountInput(amount: number, locale: AmountLocale): string {
	return amount.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 2 });
}
