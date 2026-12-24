import type { FoodItem } from '../../types/index.ts';
import { normalizeSearchText } from './fuzzy.ts';

/**
 * What people usually mean by a common word, best match first. Foods are given by the id of a
 * curated food or the exact name of a BLS entry. Official names alone would put "Reis Mehl" next
 * to boiled rice and find no "Spaghetti" at all.
 */
const EVERYDAY: readonly {
	terms: string;
	foods: readonly string[];
	/** For people who weigh before cooking and search "Nudeln roh" */
	raw?: readonly string[];
}[] = [
	{
		terms:
			'Nudel, Nudeln, Pasta, Spaghetti, Penne, Fusilli, Makkaroni, Tagliatelle, Teigwaren, noodle, noodles, macaroni, макароны, паста, спагетти, лапша, вермишель',
		foods: ['nudeln', 'Teigwaren eifrei, gekocht', 'Eierteigwaren gekocht', 'Vollkornteigwaren eifrei, gekocht'],
		raw: ['Teigwaren eifrei, roh', 'Eierteigwaren roh'],
	},
	{
		terms: 'Vollkornnudeln, Vollkornpasta, Vollkornspaghetti, wholemeal pasta, whole wheat pasta',
		foods: ['Vollkornteigwaren eifrei, gekocht', 'Vollkorneierteigwaren gekocht'],
		raw: ['Vollkornteigwaren eifrei, roh'],
	},
	{
		terms: 'Reis, Basmati, Basmatireis, Jasminreis, Langkornreis, rice, basmati rice, рис',
		foods: ['reis', 'Reis poliert, gekocht', 'Reis parboiled, poliert, gekocht', 'Reis unpoliert, gekocht'],
		raw: ['Reis poliert, roh', 'Reis parboiled, poliert, roh', 'Reis unpoliert, roh'],
	},
	{
		terms: 'Vollkornreis, Naturreis, brown rice, бурый рис',
		foods: ['Reis unpoliert, gekocht'],
		raw: ['Reis unpoliert, roh'],
	},
	{
		terms: 'Linse, Linsen, rote Linsen, lentil, lentils, чечевица',
		foods: ['Linse reif, gekocht', 'Linse rot, reif, gekocht', 'Linse reif, Konserve, abgetropft'],
		raw: ['Linse reif', 'Linse rot reif'],
	},
	{
		terms: 'Kartoffel, Kartoffeln, Salzkartoffeln, Pellkartoffeln, potato, potatoes, картофель, картошка',
		foods: ['kartoffel', 'Salzkartoffeln (Kartoffeln mit Salz gekocht)', 'Kartoffel geschält, gekocht', 'bratkartoffeln'],
		raw: ['Kartoffel geschält, roh'],
	},
	{
		terms: 'Süßkartoffel, Süßkartoffeln, Batate, sweet potato, sweet potatoes, батат',
		foods: ['Batate/Süßkartoffel, gekocht', 'Batate/Süßkartoffel, gebacken'],
		raw: ['Batate/Süßkartoffel, roh'],
	},
	{ terms: 'Brot, Brote, bread, хлеб', foods: ['scheibe-brot', 'Vollkornbrot', 'Roggenmischbrot', 'Weizenmischbrot'] },
	{
		terms: 'Toast, Toastbrot, тост',
		foods: ['Weizentoastbrot/Buttertoastbrot', 'Weizentoastbrot/Buttertoastbrot, getoastet', 'Weizenvollkorntoastbrot'],
	},
	{ terms: 'Brötchen, Semmel, Weckle, Schrippe, bread roll, roll, rolls, булочка', foods: ['broetchen'] },
	{ terms: 'Pizza, пицца', foods: ['pizza'] },
	{ terms: 'Pommes, fries, french fries, картошка фри', foods: ['pommes'] },
	{
		terms: 'Haferflocken, oats, oat flakes, овсяные хлопья',
		foods: ['muesli', 'Hafer Flocken', 'Hafer Flocken, gekocht'],
	},
	{
		terms: 'Haferbrei, Porridge, oatmeal, овсянка, овсяная каша',
		foods: ['kasha', 'Hafer Flocken, gekocht', 'Haferflockenbrei gesüßt, mit Butter und Ei'],
	},
	{ terms: 'каша', foods: ['kasha', 'Hafer Flocken, gekocht', 'Hirse gekocht', 'Buchweizen gekocht'] },
	{ terms: 'Couscous, кускус', foods: ['Couscous (Hartweizen) gekocht'], raw: ['Couscous (Hartweizen) roh'] },
	{ terms: 'Bulgur, булгур', foods: ['Bulgur (Hartweizen) gekocht'], raw: ['Bulgur (Hartweizen) roh'] },
	{ terms: 'Quinoa, киноа', foods: ['Quinoa weiß, gekocht', 'Quinoa tricolore, gekocht'], raw: ['Quinoa weiß, roh'] },
	{ terms: 'Hirse, millet, пшено', foods: ['Hirse gekocht'], raw: ['Hirse roh'] },
	{
		terms: 'Buchweizen, buckwheat, гречка, гречневая каша',
		foods: ['gretschka', 'Buchweizen gekocht', 'Buchweizen Grütze, gekocht'],
		raw: ['Buchweizen roh'],
	},
	{ terms: 'Graupen, Perlgraupen, pearl barley, перловка', foods: ['Gerste Graupen, gekocht'], raw: ['Gerste Graupen'] },
	{ terms: 'Grießbrei, Grieß, semolina, манка, манная каша', foods: ['Grießbrei einfach, gesüßt'] },
	{ terms: 'Polenta, полента', foods: ['Polenta (Maisgrieß mit Wasser, Fett und Salz) gekocht'] },
	{ terms: 'Gnocchi, ньокки', foods: ['Gnocchi gekocht'] },
	{
		terms: 'Bohne, Bohnen, beans, фасоль',
		foods: ['Kidneybohne reif, gekocht', 'Gartenbohne reif, gekocht', 'Bohne grün, gekocht'],
		raw: ['Kidneybohne reif', 'Gartenbohne reif'],
	},
	{ terms: 'grüne Bohnen, green beans', foods: ['Bohne grün, gekocht'] },
	{ terms: 'weiße Bohnen, white beans', foods: ['Gartenbohne reif, gekocht'] },
	{ terms: 'Kidneybohnen, kidney beans', foods: ['Kidneybohne reif, gekocht', 'Kidneybohne reif, Konserve, abgetropft'] },
	{
		terms: 'Kichererbse, Kichererbsen, chickpea, chickpeas, нут',
		foods: ['Kichererbse reif, gekocht', 'Kichererbse reif, Konserve, abgetropft'],
		raw: ['Kichererbse reif'],
	},
	{ terms: 'Erbse, Erbsen, peas, горох, горошек', foods: ['Erbse grün, gekocht', 'Erbse reif, gekocht'] },
	{
		terms: 'Mais, Zuckermais, Maiskolben, corn, sweetcorn, кукуруза',
		foods: ['Zuckermais gekocht', 'Zuckermais Konserve, abgetropft'],
	},
	{ terms: 'Karotte, Karotten, Möhre, Möhren, carrot, carrots, морковь', foods: ['karotte', 'Karotte/Möhre, gekocht'] },
	{ terms: 'Joghurt, yogurt, yoghurt, йогурт', foods: ['joghurt'] },
	{ terms: 'Hähnchen, Hühnchen, chicken, курица', foods: ['Hähnchen Brustfilet, gegrillt', 'Grillhähnchen'] },
	{ terms: 'Lachs, salmon, лосось', foods: ['Lachs gebraten ohne Fett (Pfanne)', 'Lachs geräuchert (Räucherlachs)'] },
	{ terms: 'Mehl, flour, мука', foods: ['Weizen Mehl, Type 405'] },
	{ terms: 'Zucker, sugar, сахар', foods: ['Zucker weiß (Raffinadezucker/Weißzucker)'] },
];

const BY_TERM = new Map(
	EVERYDAY.flatMap((entry) =>
		entry.terms.split(',').map((term) => [normalizeSearchText(term), entry] as const)
	)
);

const RAW_WORD =
	/(?:^|\s)(?:rohe?[rs]?|trocken\p{L}*|getrocknet\p{L}*|ungekocht\p{L}*|raw|dry|dried|uncooked|сыр\p{L}*|сух\p{L}*)(?=\s|$)/gu;

export interface EverydaySearch {
	/** Ids or names of the usual foods for this query, best first */
	foods: readonly string[];
	wantsRaw: boolean;
}

export function readEverydaySearch(query: string): EverydaySearch {
	const text = normalizeSearchText(query);
	const term = text.replace(RAW_WORD, ' ').trim();
	const wantsRaw = term !== text;
	const entry = BY_TERM.get(term);
	return { foods: (wantsRaw ? entry?.raw : entry?.foods) ?? [], wantsRaw };
}

/** Only the food itself: "Milchreis mit Banane roh" is a finished dish. */
const RAW = /,\s*roh$|^(?!.*\s(?:mit|und)\s).*(?<!sauce)\sroh$/i;
const DRY_GOODS =
	/^(?!.*\smit\s|Rote |Paniermehl).*(?:\sreif|(?:teigwaren|klößchen).*\sgetrocknet|Instantpulver|(?:\s|vollkorn)(?:mehl|grieß|schrot|grütze|kleie|stärke|graupen)(?:,\s*Type \d+)?|mehl)$/i;
/** Below this, raw or cooked makes no difference that matters. */
const MIN_RAW_CARBS = 15;

type NamedFood = Pick<FoodItem, 'nameDe' | 'category'>;

/** Sold raw or dry: not what is on the plate, so it ranks behind prepared food. Fruit is eaten raw. */
export function isRawFood({ nameDe, category }: NamedFood): boolean {
	return category !== 'obst' && (RAW.test(nameDe) || DRY_GOODS.test(nameDe));
}

/** Raw goods whose carb value would be far too high for what ends up on the plate. */
export function needsRawLabel(food: NamedFood & { khPer100g: number }): boolean {
	return food.khPer100g >= MIN_RAW_CARBS && isRawFood(food);
}
