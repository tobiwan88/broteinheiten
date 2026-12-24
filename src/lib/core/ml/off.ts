import type { AmountUnit, BarcodeResult } from '../../types/index.ts';
import { round1 } from '../be/calculator.ts';
import { checkEnergy } from './energyCheck.ts';

export const OFF_USER_AGENT = 'BroteinheitenPWA/0.2 (+https://broteinheiten.vercel.app)';
export const OFF_FIELDS = [
  'product_name',
  'brands',
  'quantity',
  'product_quantity_unit',
  'serving_size',
  'serving_quantity',
  'serving_quantity_unit',
  'nutrition_data_per',
  'categories_tags',
  'nutriments',
  'image_front_small_url',
].join(',');

type OffNumber = number | string;

export interface OffApiResponse {
  status?: number;
  product?: {
    product_name?: string;
    brands?: string;
    /** Free text such as "500 g" or "1 l" */
    quantity?: string;
    product_quantity_unit?: string;
    serving_size?: string;
    serving_quantity?: OffNumber;
    serving_quantity_unit?: string;
    nutrition_data_per?: string;
    categories_tags?: string[];
    image_front_small_url?: string;
    nutriments?: {
      carbohydrates_100g?: OffNumber;
      sugars_100g?: OffNumber;
      polyols_100g?: OffNumber;
      fat_100g?: OffNumber;
      proteins_100g?: OffNumber;
      fiber_100g?: OffNumber;
      /** % vol */
      alcohol_100g?: OffNumber;
      'energy-kcal_100g'?: OffNumber;
      /** kJ */
      energy_100g?: OffNumber;
      carbohydrates_serving?: OffNumber;
    };
  };
}

export function buildOffProductUrl(barcode: string): string {
  return `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
    barcode
  )}.json?fields=${OFF_FIELDS}`;
}

export function toFiniteNumber(value: unknown): number | undefined {
  const parsed = typeof value === 'string' ? Number.parseFloat(value.replace(',', '.')) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? round1(parsed) : undefined;
}

export function parseServingGrams(
  servingSize?: string,
  servingQuantity?: unknown
): number | undefined {
  const stated =
    toFiniteNumber(servingQuantity) ||
    toFiniteNumber(/([0-9]+(?:[.,][0-9]+)?)\s*(?:g|ml)\b/i.exec(servingSize ?? '')?.[1]);
  return stated !== undefined && stated > 0 ? stated : undefined;
}

/** The first unit in a text like "1 Glas (250 ml)"; undefined when none is given. */
function parseUnit(text?: string): AmountUnit | undefined {
  const unit = /\d\s*(k?g|[mcd]?l)\b/i.exec(text ?? '')?.[1];
  if (!unit) return undefined;
  return unit.toLowerCase().endsWith('l') ? 'ml' : 'g';
}

/** The amount in one unit from a text like "100 ml (87 g)". */
function parseAmountIn(unit: AmountUnit, text = ''): number | undefined {
  const pattern = unit === 'g' ? /([0-9]+(?:[.,][0-9]+)?)\s*g\b/i : /([0-9]+(?:[.,][0-9]+)?)\s*ml\b/i;
  const amount = toFiniteNumber(pattern.exec(text)?.[1]);
  return amount !== undefined && amount > 0 ? amount : undefined;
}

type OffProduct = NonNullable<OffApiResponse['product']>;

function isBeverage({ categories_tags: tags = [] }: OffProduct): boolean {
  const dry = /dried|dehydrated|instant|powder|coffees|cocoa|teas|syrup|concentrate|capsule/;
  return (
    tags.some((tag) => tag === 'en:beverages' || tag === 'en:milks' || tag === 'en:plant-milks') &&
    !tags.some((tag) => dry.test(tag))
  );
}

/**
 * What the values and the serving size refer to. "100g" is the default of the database and says
 * nothing about a drink. For anything else it holds even if the package states a volume: 100 ml of
 * ice cream weigh about 50 g. A serving in the other unit ("200 ml prepared" of a powder) cannot be
 * converted.
 */
function readUnits(product: OffProduct): { unit: AmountUnit; servingGrams?: number } {
  const per = parseUnit(product.nutrition_data_per);
  const pack = parseUnit(`1 ${product.product_quantity_unit}`) ?? parseUnit(product.quantity);
  const serving =
    parseUnit(`1 ${product.serving_quantity_unit}`) ?? parseUnit(product.serving_size);
  const beverage = isBeverage(product);
  const stated = per === 'ml' || (per === 'g' && !beverage) ? per : undefined;
  const unit = stated ?? pack ?? serving ?? (beverage ? 'ml' : 'g');
  const servingGrams =
    serving === undefined || serving === unit
      ? parseServingGrams(product.serving_size, product.serving_quantity)
      : parseAmountIn(unit, product.serving_size);
  return { unit, servingGrams };
}

/** Volunteers type these values in: a lost decimal point or swapped rows must not become a dose. */
function isPlausible(khPer100g: number, product: OffProduct): boolean {
  const nutriments = product.nutriments ?? {};
  if (khPer100g < 0 || khPer100g > 100) return false;
  const sugar = toFiniteNumber(nutriments.sugars_100g);
  if (sugar !== undefined && sugar > khPer100g + 0.5) return false;

  const kilojoules = toFiniteNumber(nutriments.energy_100g);
  const kcal =
    toFiniteNumber(nutriments['energy-kcal_100g']) ??
    (kilojoules === undefined ? undefined : kilojoules / 4.184);
  // Polyols count as carbs but have only 2.4 kcal/g
  const polyols = Math.max(0, toFiniteNumber(nutriments.polyols_100g) ?? 0);
  const polyolsInCarbs = Math.min(khPer100g, polyols);
  // 1 % vol = 0.79 g alcohol per 100 ml with 7 kcal/g
  const alcohol = Math.max(0, toFiniteNumber(nutriments.alcohol_100g) ?? 0);
  const energy = checkEnergy({
    khPer100g: khPer100g - polyolsInCarbs * 0.4,
    kcalPer100g: kcal,
    fatPer100g: toFiniteNumber(nutriments.fat_100g),
    proteinPer100g: toFiniteNumber(nutriments.proteins_100g),
    fiberPer100g: toFiniteNumber(nutriments.fiber_100g),
    otherKcal: alcohol * 5.5 + (polyols - polyolsInCarbs) * 2.4,
    hasOtherEnergy:
      alcohol === 0 && product.categories_tags?.includes('en:alcoholic-beverages') === true,
  });
  return energy !== 'contradicts';
}

export function normalizeOffProduct(
  barcode: string,
  data: OffApiResponse,
  format?: string
): Omit<BarcodeResult, 'lookupMs'> {
  if (data.status !== 1 || !data.product) {
    return {
      barcode,
      ...(format !== undefined ? { format } : {}),
      source: 'not-found',
    };
  }

  const product = data.product;
  const nutriments = product.nutriments;
  const stated = toFiniteNumber(nutriments?.carbohydrates_100g);
  const implausible = stated !== undefined && !isPlausible(stated, product);
  const khPer100g = implausible ? undefined : stated;
  const sugarPer100g = implausible ? undefined : toFiniteNumber(nutriments?.sugars_100g);
  const { unit, servingGrams } = readUnits(product);
  let khPerServing =
    khPer100g === undefined ? undefined : toFiniteNumber(nutriments?.carbohydrates_serving);
  if (khPerServing === undefined && khPer100g !== undefined && servingGrams !== undefined) {
    khPerServing = round1((khPer100g * servingGrams) / 100);
  }

  return {
    barcode,
    ...(format !== undefined ? { format } : {}),
    source: 'openfoodfacts',
    sourceUrl: `https://world.openfoodfacts.org/product/${encodeURIComponent(barcode)}`,
    productName: product.product_name?.trim() || undefined,
    brands: product.brands?.trim() || undefined,
    imageUrl: product.image_front_small_url || undefined,
    servingSizeText: product.serving_size?.trim() || undefined,
    servingGrams,
    unit,
    ...(implausible ? { implausible } : {}),
    khPer100g,
    sugarPer100g,
    khPerServing,
  };
}
