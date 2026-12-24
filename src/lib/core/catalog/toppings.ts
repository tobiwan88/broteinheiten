import type { FoodItem } from '../../types/index.ts';

export interface Topping {
	id: string;
	label: string;
	/** Fixed carbs for one usual helping */
	carbsGrams: number;
}

const TOPPINGS: readonly Topping[] = [
	{ id: 'butter', label: '+ Butter', carbsGrams: 0 },
	{ id: 'marmelade', label: '+ Marmelade / Honig', carbsGrams: 10 },
	{ id: 'nutella', label: '+ Nutella', carbsGrams: 11 },
];

const OTHER_FOODS_WITH_TOPPINGS = new Set(['waffel', 'pfannkuchen']);

export function getToppings(food: FoodItem): readonly Topping[] {
	return food.category === 'backwaren' || OTHER_FOODS_WITH_TOPPINGS.has(food.id) ? TOPPINGS : [];
}
