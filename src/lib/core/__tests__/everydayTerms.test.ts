import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BlsCatalogEntry } from '../catalog/bls.ts';
import { getFoodsByPacks } from '../catalog/foods.ts';
import { searchFoods, type FoodHit } from '../catalog/search.ts';
import { messages } from '../../state/messages.ts';

const bls = JSON.parse(
	readFileSync(new URL('../../../../static/data/bls4-catalog.json', import.meta.url), 'utf8')
) as BlsCatalogEntry[];

type Language = 'de' | 'en' | 'ru';
const LANGUAGE_INDEX = { de: undefined, en: 0, ru: 1 } as const;

function search(language: Language, query: string): FoodHit[] {
	const index = LANGUAGE_INDEX[language];
	return searchFoods({
		query,
		curated: getFoodsByPacks(['de-core', 'de-auswaerts', ...(language === 'ru' ? (['east-europe'] as const) : [])]),
		bls,
		translate: index === undefined ? undefined : (name) => messages[name]?.[index] ?? name,
		english: language === 'en',
	});
}

/** `id#variant`, `id#?` if the user has to choose, or the name of a BLS entry */
function describeHit(hit: FoodHit | undefined): string {
	if (!hit) return 'nothing';
	const { food, variantId, isSimilarName } = hit;
	const name = food.id.startsWith('bls-') ? food.nameDe : food.id;
	const variant = variantId === undefined ? '' : `#${variantId ?? '?'}`;
	return `${isSimilarName ? '~' : ''}${name}${variant}`;
}

/** First hit of common words. A wrong one means a wrong insulin dose. */
const EXPECTED: Record<Language, string> = {
	de: `
Käsespätzle = spaetzle#kaesespaetzle
Kässpätzle = spaetzle#kaesespaetzle
Spätzle = spaetzle#eierspaetzle
Laugenbrötchen = broetchen#laugen
Laugenstange = broetchen#laugen
Brezel = laugenbrezel
Butterbrezel = Laugenbrezel mit Butter
Vollkornbrötchen = broetchen#vollkorn
Körnerbrötchen = broetchen#vollkorn
Weizenbrötchen = broetchen#weizen
Roggenbrötchen = Roggenbrötchen
Milchbrötchen = Milchbrötchen (Hefeteig)
Vollkornbrot = scheibe-brot#vollkorn
Weißbrot = Weizenbrot/Weißbrot
Graubrot = scheibe-brot#misch
Schwarzbrot = Roggenvollkornbrot
Baguette = Weizenbrot/Weißbrot
Fladenbrot = Weizenfladenbrot
Knäckebrot = Roggenknäckebrot
Schokocroissant = croissant#schoko
Laugencroissant = croissant#lauge
Bagel = bagel
Wasser = Trinkwasser
Mineralwasser = Trinkwasser
Sprudel = Trinkwasser
Cola = cola-limonade
Cola Zero = cola-limonade#zero
Coca-Cola = cola-limonade
Pepsi Max = cola-limonade#zero
Sprite = cola-limonade#limo-orange
Sprite Zero = cola-limonade#zero
Mezzo Mix = cola-limonade#spezi
Red Bull = energydrink#normal
Red Bull zuckerfrei = energydrink#zero
Eistee = Eistee mit Zitronen-/Pfirsichgeschmack, gesüßt
Hafermilch = Haferdrink ungesüßt
Sojamilch = Sojadrink ungesüßt
Mandelmilch = Mandeldrink ungesüßt
Reismilch = Reisdrink ungesüßt
Kokosmilch = Kokosmilch/Kokosnussmilch
Kaffee = Kaffee (Getränk)
Kaffee mit Milch = Kaffee (Getränk) mit Milch 3,5 % Fett
Tee = Schwarztee (Getränk)
Cappuccino = latte-macchiato#ungesuesst-klein
Latte Macchiato mit Hafermilch = latte-macchiato#haferdrink
Apfelsaft = apfelschorle#pur
Apfelschorle = apfelschorle
Multivitaminsaft = orangensaft#multi
Tomatensaft = Gemüsesaft aus Tomate, mit Salz
Saft = orangensaft#?
Bier = bier-pils#normal
Malzbier = bier-pils#malzbier
alkoholfreies Weizen = weizenbier#alkoholfrei
Radler alkoholfrei = radler#alkoholfrei
Wein = wein-weinschorle#?
Weinschorle = wein-weinschorle#schorle-trocken
Sekt = Qualitätsschaumwein, Sekt, trocken
Prosecco = Qualitätsschaumwein, Sekt, trocken
Kinderpunsch = gluehwein#kinderpunsch
Schnaps = Obstbrand/Obstwasser
Naturjoghurt = joghurt#natur
Erdbeerjoghurt = joghurt#frucht
Quark = joghurt#quark
Schokopudding = Schokoladenflammeri/Schokoladenpudding
Schokoeis = Schokoladeneis
Sorbet = kugel-eis#sorbet
Kuchen = stueck-kuchen#?
Käsekuchen ohne Boden = kaesekuchen#ohne-boden
Apfelstrudel = apfelkuchen#apfelstrudel
Marmorkuchen = stueck-kuchen#ruehrkuchen
Schwarzwälder Kirschtorte = sahnetorte#schwarzwaelder
Schokomuffin = muffin#schoko
Blaubeermuffin = muffin#frucht
Keks = keks#?
Butterkeks = keks#butterkeks
Schokokeks = keks#schokokeks
Zartbitterschokolade = schokolade#zartbitter
weiße Schokolade = schokolade#weiss
Nutella = Nuss-Nougat-Creme
Marmelade = Konfitüre extra
Nachos = kartoffelchips#tortilla
Popcorn salzig = popcorn#salzig
Nüsse = nuesse#?
Mandeln = nuesse#mandeln-walnuss
Cashews = nuesse#cashew
Erdnüsse = nuesse#erdnuss
Datteln = Dattel getrocknet
getrocknete Aprikosen = Aprikose getrocknet
Haferflocken = muesli#haferflocken
Knuspermüsli = muesli#granola
Lasagne = lasagne#bolognese
Gemüselasagne = lasagne#gemuese
Spinatlasagne = lasagne#gemuese
Spaghetti Bolognese = Eierteigwaren mit Bologneser Sauce
Semmelknödel = kloesse-knoedel#semmel
Süßkartoffelpommes = Batate/Süßkartoffel, frittiert, gesalzen
Wedges = kartoffelecken
Kartoffelpuffer = Kartoffelpuffer/Reibekuchen, gebraten
Kartoffelsuppe = cremesuppe-eintopf#kartoffel-kuerbis
Linseneintopf = cremesuppe-eintopf#huelsenfrucht
Tomatensuppe = cremesuppe-eintopf#tomate
Suppe = cremesuppe-eintopf#?
Salat = Gemischter Salat mit Essigmarinade
Döner = doener-kebab#fladenbrot
Dönerteller = doener-kebab#teller-ohne
Lahmacun = dueruem-lahmacun#lahmacun-pur
Veggieburger = burger#chicken-veggie
Bratwurst = Bratwurst gebraten
Currywurst = bratwurst-broetchen#nur-currywurst
Schnitzel natur = schnitzel#natur
Cordon Bleu = schnitzel#cordon-bleu
Chicken Nuggets = chicken-nuggets
Sashimi = sushi#sashimi
Sushi ohne Reis = sushi#sashimi
Senf = Senf mittelscharf
Mozzarella = Mozzarella mind. 45 % Fett i. Tr.
Äpfel = apfel
Trauben = weintrauben
Blaubeeren = Heidelbeere roh
Mango = Mango roh
Haferm = Haferdrink ungesüßt
Käsespä = spaetzle#kaesespaetzle
Gemüselas = lasagne#gemuese
`,
	en: `
coke = cola-limonade
coke zero = cola-limonade#zero
diet coke = cola-limonade#zero
pepsi max = cola-limonade#zero
lemonade = cola-limonade#limo-orange
energy drink = energydrink#normal
water = Trinkwasser
sparkling water = Trinkwasser
coffee = Kaffee (Getränk)
black coffee = Kaffee (Getränk)
tea = Schwarztee (Getränk)
iced tea = Eistee mit Zitronen-/Pfirsichgeschmack, gesüßt
oat milk = Haferdrink ungesüßt
soy milk = Sojadrink ungesüßt
almond milk = Mandeldrink ungesüßt
orange juice = orangensaft#osaft
apple juice = apfelschorle#pur
juice = orangensaft#?
beer = bier-pils#normal
non-alcoholic beer = bier-pils#alkoholfrei
sparkling wine = Qualitätsschaumwein, Sekt, trocken
white bread = Weizenbrot/Weißbrot
wholemeal bread = scheibe-brot#vollkorn
bread roll = broetchen
pretzel = laugenbrezel
bagel = bagel
spaghetti bolognese = Eierteigwaren mit Bologneser Sauce
mac and cheese = Eierteigwaren mit vier Käsesorten
vegetable lasagne = lasagne#gemuese
brown rice = Reis unpoliert, gekocht
mashed potatoes = kartoffelpueree#klassisch
baked potato = Folienkartoffeln gebacken
roast potatoes = bratkartoffeln
crisps = kartoffelchips#klassisch
sausage = Bratwurst gebraten
chicken nuggets = chicken-nuggets
fish fingers = fischstaebchen
lentil soup = cremesuppe-eintopf#huelsenfrucht
greek yogurt = joghurt#natur
fruit yogurt = joghurt#frucht
cake = stueck-kuchen#?
chocolate muffin = muffin#schoko
cookie = keks#?
dark chocolate = schokolade#zartbitter
milk chocolate = schokolade#vollmilch
white chocolate = schokolade#weiss
candy = bonbon
ice cream = kugel-eis#milcheis
salted popcorn = popcorn#salzig
nuts = nuesse#?
almonds = nuesse#mandeln-walnuss
cashews = nuesse#cashew
blueberries = Heidelbeere roh
raspberries = Himbeere roh
raisins = Rosine/Sultanine (Weinbeere getrocknet)
dates = Dattel getrocknet
`,
	ru: `
кола = cola-limonade
кола зеро = cola-limonade#zero
кока-кола без сахара = cola-limonade#zero
вода = Trinkwasser
минеральная вода = Trinkwasser
чай = Schwarztee (Getränk)
кофе = Kaffee (Getränk)
кофе с молоком = Kaffee (Getränk) mit Milch 3,5 % Fett
овсяное молоко = Haferdrink ungesüßt
сок = orangensaft#?
яблочный сок = apfelschorle#pur
томатный сок = Gemüsesaft aus Tomate, mit Salz
пиво = bier-pils#normal
безалкогольное пиво = bier-pils#alkoholfrei
водка = Wodka
шампанское = Qualitätsschaumwein, Sekt, trocken
чёрный хлеб = Roggenvollkornbrot
белый хлеб = Weizenbrot/Weißbrot
батон = Weizenbrot/Weißbrot
лаваш = Weizenfladenbrot
овощная лазанья = lasagne#gemuese
манная каша = kasha#griess
рисовая каша = Milchreis gesüßt, mit Milch 3,5 % Fett
каша = kasha#?
картофельное пюре = kartoffelpueree#klassisch
драники = Kartoffelpuffer/Reibekuchen, gebraten
вареники = wareniki#?
вареники с картошкой = wareniki#kartoffel
вареники с вишней = wareniki#kirsche
вареники с творогом = wareniki#quark
блины = bliny#natur
блины с творогом = bliny#quark
пирожки с капустой = piroschki#kohl-fleisch
борщ = borschtsch
гороховый суп = cremesuppe-eintopf#huelsenfrucht
шашлык = Schaschlik (mit Schweinefleisch) gegrillt
шаурма = doener-kebab#fladenbrot
колбаса = Fleischwurst
котлета = Frikadellen gebraten
сметана = Sauerrahm/Saure Sahne, mind. 10 % Fett
творог = joghurt#quark
печенье = keks#?
шоколад = schokolade#vollmilch
тёмный шоколад = schokolade#zartbitter
мороженое = kugel-eis#milcheis
варенье = Konfitüre extra
сгущёнка = Kondensmilch mind. 8 % Fett, gezuckert
финики = Dattel getrocknet
курага = Aprikose getrocknet
черешня = kirschen
грибы = Champignon gebraten ohne Fett (Pfanne)
майонез = Mayonnaise (Fertigprodukt)
`,
};

const cases = (language: Language) =>
	EXPECTED[language]
		.trim()
		.split('\n')
		.map((line) => line.split(' = ') as [string, string]);

describe('first hit for everyday words', () => {
	it.each(cases('de'))('German: %s', (query, expected) => {
		expect(describeHit(search('de', query)[0])).toBe(expected);
	});
	it.each(cases('en'))('English: %s', (query, expected) => {
		expect(describeHit(search('en', query)[0])).toBe(expected);
	});
	it.each(cases('ru'))('Russian: %s', (query, expected) => {
		expect(describeHit(search('ru', query)[0])).toBe(expected);
	});
});

describe('uncertain searches', () => {
	it('marks foods that only have a similar name', () => {
		expect(search('de', 'Käsekuhcen')[0]).toMatchObject({ isSimilarName: true });
		expect(search('de', 'Käsekuchen')[0]?.isSimilarName).toBeUndefined();
	});

	it('does not guess from short words that differ by a letter', () => {
		expect(search('en', 'cuke')).toEqual([]);
		expect(search('ru', 'солянка')).toEqual([]);
	});

	it('asks when the query rules something out without naming a variant', () => {
		const variantOf = (query: string, id: string) =>
			search('de', query).find(({ food }) => food.id === id)?.variantId;
		expect(variantOf('Pfannkuchen ohne Zucker', 'pfannkuchen')).toBeNull();
		expect(variantOf('Döner ohne Brot', 'doener-kebab')).toBe('teller-ohne');
	});
});
