/** g; far more than a large plate of pasta. A single entry above this is most likely a typo. */
const MAX_USUAL_CARBS = 200;
/** g; below this, even a mistyped amount changes little. */
const MIN_NOTABLE_CARBS = 60;
/** Two large portions are common, ten times the usual one is an extra digit. */
const MAX_PORTION_FACTOR = 3;

interface AmountToCheck {
	amount: number;
	carbsGrams: number;
	/** Usual amounts of this food; none for a food without known portions */
	usualAmounts?: readonly number[];
}

/** An amount worth a second look before it is counted, e.g. "1500" typed for "150". */
export function isUnusuallyLarge({ amount, carbsGrams, usualAmounts = [] }: AmountToCheck): boolean {
	if (carbsGrams > MAX_USUAL_CARBS) return true;
	if (usualAmounts.length === 0 || carbsGrams <= MIN_NOTABLE_CARBS) return false;
	return amount > Math.max(...usualAmounts) * MAX_PORTION_FACTOR;
}
