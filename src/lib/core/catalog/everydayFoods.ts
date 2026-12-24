export interface EverydayFood {
	/** Comma-separated search words, all languages */
	terms: string;
	foods: readonly string[];
	/** For people who weigh before cooking and search "Nudeln roh" */
	raw?: readonly string[];
}

/**
 * What people usually mean by a common word, best match first. Foods are given by the exact name
 * of a BLS entry or the id of a curated food: `id#variant` when the word names a variant, `id#?`
 * when it fits several and the user has to choose. Official names alone would put "Reis Mehl"
 * next to boiled rice and find no "Spaghetti" at all.
 *
 * Foods of the optional packs need a BLS entry behind them, for when the pack is switched off.
 */
export const EVERYDAY_FOODS: readonly EverydayFood[] = [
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
	{ terms: 'Brot, Brote, bread, хлеб, бутерброд', foods: ['scheibe-brot', 'Vollkornbrot', 'Roggenmischbrot', 'Weizenmischbrot'] },
	{ terms: 'Brötchen, Semmel, Weckle, Schrippe, bread roll, roll, rolls, булочка', foods: ['broetchen'] },
	{ terms: 'Pizza, пицца', foods: ['pizza'] },
	{ terms: 'Pommes, fries, french fries, картошка фри, картофель фри', foods: ['pommes'] },
	{
		terms: 'Haferflocken, oats, oat flakes, овсяные хлопья',
		foods: ['muesli#haferflocken', 'Hafer Flocken', 'Hafer Flocken, gekocht'],
	},
	{
		terms: 'Haferbrei, Porridge, Overnight Oats, oatmeal, овсянка, овсяная каша',
		foods: ['kasha#hafer', 'Hafer Flocken, gekocht', 'Haferflockenbrei gesüßt, mit Butter und Ei'],
	},
	{ terms: 'каша', foods: ['kasha#?', 'Hafer Flocken, gekocht', 'Hirse gekocht', 'Buchweizen gekocht'] },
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
	{ terms: 'Grießbrei, Grieß, semolina, манка, манная каша', foods: ['kasha#griess', 'Grießbrei einfach, gesüßt'] },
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
	{ terms: 'Hähnchen, Hähnchenbrust, Hühnchen, chicken, chicken breast, курица', foods: ['Hähnchen Brustfilet, gegrillt', 'Grillhähnchen'] },
	{ terms: 'Lachs, Fisch, salmon, fish, лосось, рыба', foods: ['Lachs gebraten ohne Fett (Pfanne)', 'Lachs geräuchert (Räucherlachs)'] },
	{ terms: 'Mehl, flour, мука', foods: ['Weizen Mehl, Type 405'] },
	{ terms: 'Zucker, sugar, сахар', foods: ['Zucker weiß (Raffinadezucker/Weißzucker)'] },

	// Getränke
	{
		terms: 'Wasser, Mineralwasser, Leitungswasser, Trinkwasser, Sprudel, stilles Wasser, Sprudelwasser, water, tap water, mineral water, sparkling water, still water, вода, минеральная вода, минералка, газированная вода',
		foods: ['Trinkwasser', 'Natürliches Mineralwasser', 'Natürliches Mineralwasser mit Kohlensäure'],
	},
	{
		terms: 'Cola, Coke, Coca Cola, Kola, кола, кока кола, пепси, Pepsi, Pepsi Cola, Afri Cola',
		foods: ['cola-limonade', 'Colagetränk koffeinhaltig'],
	},
	{
		terms: 'Limo, Limonade, Fanta, Sprite, 7up, Orangenlimonade, Zitronenlimonade, soda, soft drink, lemonade, лимонад, фанта, спрайт',
		foods: ['cola-limonade#limo-orange', 'Orangenlimonade'],
	},
	{ terms: 'Spezi, Mezzo Mix, Cola Mix, Colamix', foods: ['cola-limonade#spezi', 'Cola-Misch-Getränk Orange'] },
	{
		terms: 'Energydrink, Energy Drink, Energy, Red Bull, Redbull, Monster Energy, energy drinks, энергетик, энергетический напиток, ред булл',
		foods: ['energydrink#normal'],
	},
	{ terms: 'Eistee, Ice Tea, Iced Tea, холодный чай', foods: ['Eistee mit Zitronen-/Pfirsichgeschmack, gesüßt'] },
	{
		terms: 'Tee, Schwarztee, schwarzer Tee, ungesüßter Tee, Tee ohne Zucker, tea, black tea, чай, чёрный чай, чай без сахара',
		foods: ['Schwarztee (Getränk)', 'Grüntee (Getränk)', 'Kräutertee (Getränk)', 'Früchtetee (Getränk)'],
	},
	{ terms: 'Tee mit Zucker, gesüßter Tee, tea with sugar, чай с сахаром', foods: ['Schwarztee (Getränk) mit Zucker'] },
	{ terms: 'grüner Tee, Grüntee, green tea, зелёный чай', foods: ['Grüntee (Getränk)'] },
	{
		terms: 'Kräutertee, Pfefferminztee, Kamillentee, herbal tea, peppermint tea, травяной чай',
		foods: ['Kräutertee (Getränk)'],
	},
	{ terms: 'Früchtetee, fruit tea, фруктовый чай', foods: ['Früchtetee (Getränk)'] },
	{
		terms: 'Kaffee, schwarzer Kaffee, Kaffee schwarz, Filterkaffee, Americano, Kaffee ohne Zucker, coffee, black coffee, filter coffee, кофе, чёрный кофе, кофе без сахара, американо',
		foods: ['Kaffee (Getränk)', 'Kaffee (Getränk) mit Milch 3,5 % Fett', 'latte-macchiato'],
	},
	{
		terms: 'Kaffee mit Milch, coffee with milk, white coffee, кофе с молоком',
		foods: ['Kaffee (Getränk) mit Milch 3,5 % Fett', 'latte-macchiato#kuhmilch'],
	},
	{ terms: 'Kaffee mit Zucker, coffee with sugar, кофе с сахаром', foods: ['Kaffee (Getränk) mit Zucker'] },
	{
		terms: 'Kaffee mit Milch und Zucker, coffee with milk and sugar, кофе с молоком и сахаром',
		foods: ['Kaffee (Getränk) mit Milch 3,5 % Fett und Zucker'],
	},
	{ terms: 'Espresso, эспрессо', foods: ['Espresso (Getränk)'] },
	{
		terms: 'Latte, Latte Macchiato, Milchkaffee, Flat White, caffe latte, cafe latte, латте, латте макиато',
		foods: ['latte-macchiato#kuhmilch'],
	},
	{
		terms: 'Cappuccino, капучино',
		foods: ['latte-macchiato#ungesuesst-klein', 'Cappuccino (Getränk) mit Milch 3,5 % Fett'],
	},
	{
		terms: 'Haferlatte, Hafer Latte, Cappuccino mit Hafermilch, Latte mit Hafermilch, Latte Macchiato mit Hafermilch, oat latte, oat milk latte, латте на овсяном молоке',
		foods: ['latte-macchiato#haferdrink'],
	},
	{
		terms: 'Kakao, heiße Schokolade, Schokomilch, Trinkschokolade, hot chocolate, cocoa, chocolate milk, какао, горячий шоколад',
		foods: ['kakao#klassisch'],
	},
	{
		terms: 'Hafermilch, Haferdrink, Hafer Milch, oat milk, oat drink, oatmilk, овсяное молоко',
		foods: ['Haferdrink ungesüßt', 'Haferdrink gesüßt, aromatisiert'],
	},
	{ terms: 'Sojamilch, Sojadrink, soy milk, soya milk, soy drink, соевое молоко', foods: ['Sojadrink ungesüßt'] },
	{ terms: 'Mandelmilch, Mandeldrink, almond milk, almond drink, миндальное молоко', foods: ['Mandeldrink ungesüßt'] },
	{ terms: 'Reismilch, Reisdrink, rice milk, rice drink, рисовое молоко', foods: ['Reisdrink ungesüßt'] },
	{ terms: 'Kokosmilch, coconut milk, кокосовое молоко', foods: ['Kokosmilch/Kokosnussmilch'] },
	{ terms: 'Saft, Fruchtsaft, juice, fruit juice, сок, фруктовый сок', foods: ['orangensaft#?', 'Apfelsaft'] },
	{ terms: 'Orangensaft, O Saft, orange juice, апельсиновый сок', foods: ['orangensaft#osaft'] },
	{
		terms: 'Multivitaminsaft, Multisaft, Multivitamin, multivitamin juice, мультивитаминный сок',
		foods: ['orangensaft#multi', 'Mehrfruchtsaft angereichert mit Vitaminen (Multivitaminsaft)'],
	},
	{ terms: 'Apfelsaft, apple juice, яблочный сок', foods: ['apfelschorle#pur', 'Apfelsaft'] },
	{ terms: 'Schorle, Saftschorle', foods: ['apfelschorle', 'wein-weinschorle#schorle-trocken'] },
	{ terms: 'Traubensaft, grape juice, виноградный сок', foods: ['Traubensaft'] },
	{ terms: 'Tomatensaft, tomato juice, томатный сок', foods: ['Gemüsesaft aus Tomate, mit Salz'] },
	{ terms: 'Karottensaft, Möhrensaft, carrot juice, морковный сок', foods: ['Gemüsesaft aus Karotte/Möhre'] },
	{
		terms: 'Bier, Pils, Helles, Export, Kölsch, beer, lager, pils beer, пиво',
		foods: ['bier-pils#normal', 'Pilsner Bier', 'Lagerbier hell'],
	},
	{
		terms: 'alkoholfreies Bier, Bier alkoholfrei, Bier ohne Alkohol, non alcoholic beer, alcohol free beer, beer without alcohol, безалкогольное пиво, пиво безалкогольное',
		foods: ['bier-pils#alkoholfrei'],
	},
	{ terms: 'Malzbier, Malztrunk, malt beer, солодовое пиво', foods: ['bier-pils#malzbier'] },
	{ terms: 'Weizen, Weizenbier, Weißbier, Hefeweizen, wheat beer, пшеничное пиво', foods: ['weizenbier#normal'] },
	{
		terms: 'alkoholfreies Weizen, alkoholfreies Weizenbier, Weizen alkoholfrei, Weizenbier alkoholfrei, alcohol free wheat beer',
		foods: ['weizenbier#alkoholfrei'],
	},
	{ terms: 'Radler, Alster, Alsterwasser, shandy, радлер', foods: ['radler#normal'] },
	{ terms: 'Radler alkoholfrei, alkoholfreies Radler', foods: ['radler#alkoholfrei'] },
	{ terms: 'Wein, wine, вино', foods: ['wein-weinschorle#?'] },
	{
		terms: 'Rotwein, Weißwein, Rosé, red wine, white wine, rose wine, красное вино, белое вино',
		foods: ['wein-weinschorle#?'],
	},
	{
		terms: 'Sekt, Prosecco, Schaumwein, Champagner, Cava, sparkling wine, champagne, шампанское, игристое вино, просекко',
		foods: ['Qualitätsschaumwein, Sekt, trocken', 'Qualitätsschaumwein, Sekt, herb/brut', 'Qualitätsschaumwein, Sekt, halbtrocken'],
	},
	{ terms: 'Weinschorle, wine spritzer', foods: ['wein-weinschorle#schorle-trocken'] },
	{ terms: 'Glühwein, mulled wine, глинтвейн', foods: ['gluehwein#gluehwein'] },
	{
		terms: 'Kinderpunsch, alkoholfreier Punsch, alkoholfreier Glühwein, kids punch',
		foods: ['gluehwein#kinderpunsch'],
	},
	{ terms: 'Punsch, punch', foods: ['gluehwein#?'] },
	{
		terms: 'Schnaps, Korn, Obstler, Klarer, schnapps, spirits',
		foods: ['Obstbrand/Obstwasser', 'Wodka', 'Whisky/Whiskey'],
	},
	{ terms: 'Wodka, vodka, водка', foods: ['Wodka'] },
	{ terms: 'Milchshake, milkshake, молочный коктейль', foods: ['Milchshake 3,5 % Fett, aromatisiert, gesüßt'] },
	{ terms: 'Eiskaffee, iced coffee, айс кофе', foods: ['eiskaffee#eiskaffee'] },
	{ terms: 'Eisschokolade, iced chocolate', foods: ['eiskaffee#eisschokolade'] },

	// Milchprodukte
	{ terms: 'Naturjoghurt, natural yogurt, plain yogurt, натуральный йогурт', foods: ['joghurt#natur'] },
	{
		terms: 'griechischer Joghurt, Joghurt griechischer Art, greek yogurt, greek yoghurt, греческий йогурт',
		foods: ['joghurt#natur'],
	},
	{
		terms: 'Fruchtjoghurt, Erdbeerjoghurt, Kirschjoghurt, Vanillejoghurt, fruit yogurt, strawberry yogurt, фруктовый йогурт',
		foods: ['joghurt#frucht'],
	},
	{
		terms: 'Quark, Magerquark, Speisequark, curd, quark cheese, творог',
		foods: ['joghurt#quark', 'Speisequark Magerstufe, Magerquark < 10 % Fett i. Tr.'],
	},
	{ terms: 'Fruchtquark, Früchtequark, fruit quark', foods: ['Früchtequark'] },
	{ terms: 'Schlagsahne, Sahne, cream, whipped cream, сливки', foods: ['Schlagsahne mind. 30 % Fett'] },
	{ terms: 'saure Sahne, Sauerrahm, Schmand, sour cream, сметана', foods: ['Sauerrahm/Saure Sahne, mind. 10 % Fett'] },
	{ terms: 'Kefir, кефир', foods: ['Kefir mind. 3,5 % Fett'] },
	{
		terms: 'gezuckerte Kondensmilch, Milchmädchen, condensed milk, сгущёнка, сгущённое молоко',
		foods: ['Kondensmilch mind. 8 % Fett, gezuckert'],
	},
	{
		terms: 'Schokopudding, Schokoladenpudding, chocolate pudding, шоколадный пудинг',
		foods: ['Schokoladenflammeri/Schokoladenpudding'],
	},
	{
		terms: 'Vanillepudding, Pudding, vanilla pudding, custard, пудинг, ванильный пудинг',
		foods: ['Vanillepudding, Flammeri, zubereitet aus Pulver und Milch 3,5 % Fett'],
	},
	{
		terms: 'Milchreis, rice pudding, рисовая каша',
		foods: ['Milchreis gesüßt, mit Milch 3,5 % Fett', 'Reisbrei gesüßt, mit Milch 3,5 % Fett'],
	},
	{ terms: 'Hirsebrei, пшённая каша', foods: ['kasha#hirse', 'Hirse gekocht'] },

	// Brot und Gebäck
	{
		terms: 'Laugenbrötchen, Laugensemmel, Laugenweckle, Laugenweck, Laugenstange, pretzel roll, lye roll',
		foods: ['broetchen#laugen', 'Laugengebäck mit Hagelsalz'],
	},
	{ terms: 'Brezel, Breze, Brezn, Brezen, pretzel, soft pretzel, брецель, крендель', foods: ['laugenbrezel'] },
	{
		terms: 'Butterbrezel, Butterbreze, Brezel mit Butter, Butterbrezn, buttered pretzel',
		foods: ['Laugenbrezel mit Butter'],
	},
	{ terms: 'Butterbrot, bread and butter, bread with butter, хлеб с маслом', foods: ['scheibe-brot'] },
	{
		terms: 'Vollkornbrötchen, Körnerbrötchen, Mehrkornbrötchen, Körnersemmel, Vollkornsemmel, wholemeal roll, whole grain roll, булочка из цельнозерновой муки',
		foods: ['broetchen#vollkorn'],
	},
	{ terms: 'Weizenbrötchen, helles Brötchen, Kaiserbrötchen, white roll', foods: ['broetchen#weizen'] },
	{ terms: 'Bagel, bagels, бейгл', foods: ['bagel'] },
	{
		terms: 'Toast, Toastbrot, Buttertoast, тост',
		foods: ['Weizentoastbrot/Buttertoastbrot', 'Weizentoastbrot/Buttertoastbrot, getoastet', 'Weizenvollkorntoastbrot'],
	},
	{
		terms: 'Vollkornbrot, wholemeal bread, wholegrain bread, whole wheat bread, brown bread, цельнозерновой хлеб',
		foods: ['scheibe-brot#vollkorn', 'Vollkornbrot'],
	},
	{
		terms: 'Schwarzbrot, black bread, dark bread, чёрный хлеб',
		foods: ['Roggenvollkornbrot', 'borodinski-brot', 'Pumpernickel'],
	},
	{
		terms: 'Mischbrot, Graubrot, Bauernbrot, Weizenmischbrot, Roggenmischbrot, Sauerteigbrot, sourdough bread',
		foods: ['scheibe-brot#misch', 'Roggenmischbrot', 'Weizenmischbrot'],
	},
	{
		terms: 'Weißbrot, Baguette, Ciabatta, Stangenbrot, white bread, french bread, батон, белый хлеб, багет, чиабатта',
		foods: ['Weizenbrot/Weißbrot'],
	},
	{ terms: 'Roggenbrot, rye bread, ржаной хлеб', foods: ['Roggenbrot'] },
	{
		terms: 'Fladenbrot, Pita, Pitabrot, Naan, flatbread, pita bread, naan bread, лаваш, лепёшка, пита',
		foods: ['Weizenfladenbrot'],
	},
	{ terms: 'Knäckebrot, crispbread, хлебцы', foods: ['Roggenknäckebrot'] },
	{ terms: 'Tortilla, Tortillafladen, Weizentortilla, flour tortilla, тортилья', foods: ['Weizentortilla'] },
	{ terms: 'Schokobrötchen, chocolate roll', foods: ['Schokobrötchen (Hefeteig)'] },
	{
		terms: 'Schokocroissant, chocolate croissant, pain au chocolat, круассан с шоколадом',
		foods: ['croissant#schoko'],
	},
	{ terms: 'Laugencroissant, pretzel croissant', foods: ['croissant#lauge'] },
	{ terms: 'Croissant, Buttercroissant, Hörnchen, круассан', foods: ['croissant#butter'] },
	{
		terms: 'Käsebrötchen, Wurstbrötchen, belegtes Brötchen, filled roll, cheese roll',
		foods: ['belegtes-broetchen#weizen'],
	},
	{
		terms: 'Käsebrot, Wurstbrot, belegtes Brot, cheese sandwich, бутерброд с сыром, бутерброд с колбасой',
		foods: ['scheibe-brot'],
	},
	{ terms: 'Sandwich, Toastsandwich, Toast Sandwich, сэндвич', foods: ['belegtes-broetchen#toast-sandwich'] },

	// Kuchen und Süßes
	{ terms: 'Käsekuchen, cheesecake, чизкейк', foods: ['kaesekuchen#klassisch', 'stueck-kuchen#kaese'] },
	{ terms: 'Kuchen, cake, торт, пирог', foods: ['stueck-kuchen#?'] },
	{
		terms: 'Apfelkuchen, apple cake, apple pie, яблочный пирог',
		foods: ['apfelkuchen#apfel-klassisch', 'stueck-kuchen#obst'],
	},
	{
		terms: 'Apfelstrudel, apple strudel, штрудель',
		foods: ['apfelkuchen#apfelstrudel', 'Apfelstrudel (Blätterteig)'],
	},
	{
		terms: 'Obstkuchen, Obstboden, Erdbeerkuchen, fruit cake, strawberry cake',
		foods: ['apfelkuchen#obstboden', 'stueck-kuchen#obst'],
	},
	{
		terms: 'Marmorkuchen, Rührkuchen, Sandkuchen, marble cake, sponge cake, pound cake, кекс',
		foods: ['stueck-kuchen#ruehrkuchen', 'streuselkuchen#ruehrkuchen'],
	},
	{ terms: 'Torte, Sahnetorte, cream cake, gateau', foods: ['sahnetorte#erdbeer-sahne', 'stueck-kuchen#sahne'] },
	{ terms: 'Schwarzwälder, Schwarzwälder Kirschtorte, black forest cake', foods: ['sahnetorte#schwarzwaelder'] },
	{ terms: 'Hefezopf, Rosinenstuten, Rosinenbrot', foods: ['streuselkuchen#hefezopf'] },
	{ terms: 'Donut, Doughnut, donuts, пончик', foods: ['Donut (Hefeteig) frittiert'] },
	{
		terms: 'Pfannkuchen, Crêpe, Eierkuchen, pancake, pancakes, crepes, блинчики',
		foods: ['pfannkuchen#natur'],
	},
	{ terms: 'Eis, Eiscreme, Kugel Eis, ice cream, gelato, мороженое', foods: ['kugel-eis#milcheis', 'Vanilleeis'] },
	{ terms: 'Vanilleeis, vanilla ice cream, ванильное мороженое', foods: ['kugel-eis#milcheis', 'Vanilleeis'] },
	{ terms: 'Schokoeis, Schokoladeneis, chocolate ice cream, шоколадное мороженое', foods: ['Schokoladeneis'] },
	{ terms: 'Erdbeereis, strawberry ice cream, клубничное мороженое', foods: ['Erdbeereis'] },
	{ terms: 'Sorbet, Fruchteis, Fruchtsorbet, сорбет', foods: ['kugel-eis#sorbet', 'Frucht-Sorbet'] },
	{ terms: 'Schokomuffin, chocolate muffin, шоколадный маффин', foods: ['muffin#schoko'] },
	{ terms: 'Blaubeermuffin, Heidelbeermuffin, blueberry muffin, маффин с черникой', foods: ['muffin#frucht'] },
	{ terms: 'Muffin, маффин', foods: ['muffin'] },
	{ terms: 'Keks, Kekse, Plätzchen, cookie, cookies, biscuit, biscuits, печенье', foods: ['keks#?'] },
	{ terms: 'Butterkeks, Butterkekse, butter biscuit, butter cookie, песочное печенье', foods: ['keks#butterkeks'] },
	{
		terms: 'Schokokeks, Schokokekse, chocolate cookie, chocolate chip cookie, chocolate biscuit, шоколадное печенье',
		foods: ['keks#schokokeks'],
	},
	{ terms: 'Doppelkeks, Prinzenrolle, Oreo, sandwich biscuit', foods: ['keks#doppelkeks'] },
	{ terms: 'Schokolade, Schoki, chocolate, шоколад', foods: ['schokolade#vollmilch'] },
	{ terms: 'Vollmilchschokolade, Milchschokolade, milk chocolate, молочный шоколад', foods: ['schokolade#vollmilch'] },
	{
		terms: 'Zartbitterschokolade, Zartbitter, dunkle Schokolade, Bitterschokolade, dark chocolate, тёмный шоколад, горький шоколад',
		foods: ['schokolade#zartbitter'],
	},
	{ terms: 'weiße Schokolade, white chocolate, белый шоколад', foods: ['schokolade#weiss'] },
	{
		terms: 'Gummibärchen, Fruchtgummi, Weingummi, gummy bears, wine gums, gummies, мармелад, жевательный мармелад',
		foods: ['gummibaerchen'],
	},
	{ terms: 'Bonbon, Bonbons, Lutscher, candy, sweets, hard candy, lollipop, леденцы, карамель', foods: ['bonbon'] },
	{ terms: 'конфеты, chocolates, Pralinen, Praline', foods: ['praline'] },
	{
		terms: 'Nutella, Nougatcreme, Nuss Nougat Creme, Schokocreme, Schokoaufstrich, chocolate spread, hazelnut spread, нутелла, шоколадная паста',
		foods: ['Nuss-Nougat-Creme'],
	},
	{
		terms: 'Marmelade, Konfitüre, Erdbeermarmelade, jam, marmalade, варенье, джем, повидло',
		foods: ['Konfitüre extra'],
	},
	{ terms: 'Honig, honey, мёд', foods: ['Honig'] },
	{ terms: 'Traubenzucker, Dextro Energen, glucose, dextrose, глюкоза, декстроза', foods: ['Traubenzucker (Dextrose/Glukose)'] },
	{ terms: 'Müsli, cereal, мюсли', foods: ['muesli#basis'] },
	{
		terms: 'Schokomüsli, chocolate muesli, chocolate cereal, шоколадные мюсли',
		foods: ['Müslimischung mit Schokolade, gesüßt', 'Knuspermüslimischung mit Schokolade, gesüßt'],
	},
	{ terms: 'Knuspermüsli, Granola, Crunchy, гранола', foods: ['muesli#granola'] },
	{ terms: 'Müsliriegel, cereal bar, muesli bar, granola bar, злаковый батончик', foods: ['muesliriegel'] },
	{ terms: 'Cornflakes, corn flakes, кукурузные хлопья', foods: ['Cornflakes ungesüßt', 'Cornflakes gesüßt'] },

	// Knabbereien und Nüsse
	{ terms: 'Chips, Kartoffelchips, Paprikachips, crisps, potato chips, чипсы', foods: ['kartoffelchips#klassisch'] },
	{ terms: 'Nachos, Tortillachips, Tortilla Chips, начос', foods: ['kartoffelchips#tortilla'] },
	{ terms: 'Cracker, crackers, Salzcracker, Tuc, крекер, крекеры', foods: ['salzstangen#cracker', 'Cracker'] },
	{ terms: 'Flips, Erdnussflips, peanut puffs, кукурузные палочки', foods: ['Erdnussflips'] },
	{ terms: 'Popcorn, süßes Popcorn, sweet popcorn, попкорн, сладкий попкорн', foods: ['popcorn#suess'] },
	{ terms: 'Popcorn salzig, salziges Popcorn, salted popcorn, солёный попкорн', foods: ['popcorn#salzig'] },
	{ terms: 'Nüsse, Nussmischung, gemischte Nüsse, nuts, mixed nuts, орехи', foods: ['nuesse#?'] },
	{ terms: 'Erdnüsse, Erdnuss, peanut, peanuts, арахис', foods: ['nuesse#erdnuss', 'Erdnuss geröstet'] },
	{ terms: 'Cashew, Cashews, Cashewkerne, Cashewnüsse, cashew nuts, кешью', foods: ['nuesse#cashew'] },
	{ terms: 'Mandel, Mandeln, almond, almonds, миндаль', foods: ['nuesse#mandeln-walnuss', 'Mandel süß'] },
	{
		terms: 'Walnuss, Walnüsse, Haselnuss, Haselnüsse, walnut, walnuts, hazelnut, hazelnuts, грецкий орех, грецкие орехи, фундук',
		foods: ['nuesse#mandeln-walnuss'],
	},
	{ terms: 'Rosine, Rosinen, raisin, raisins, sultanas, изюм', foods: ['Rosine/Sultanine (Weinbeere getrocknet)'] },
	{
		terms: 'Dattel, Datteln, Medjool Datteln, date, dates, финик, финики',
		foods: ['Dattel getrocknet', 'Dattel roh'],
	},
	{ terms: 'frische Datteln, fresh dates, свежие финики', foods: ['Dattel roh'] },
	{ terms: 'Trockenpflaumen, getrocknete Pflaumen, Backpflaumen, prunes, чернослив', foods: ['Pflaume getrocknet'] },
	{ terms: 'getrocknete Aprikosen, Trockenaprikosen, dried apricots, курага', foods: ['Aprikose getrocknet'] },
	{ terms: 'getrocknete Feigen, dried figs, инжир', foods: ['Feige getrocknet'] },

	// Teigwaren und Reis
	{ terms: 'Spätzle, Knöpfle, Eierspätzle, шпецле', foods: ['spaetzle#eierspaetzle'] },
	{
		terms: 'Käsespätzle, Kässpätzle, Käsespatzen, Kasspatzen, cheese spaetzle, шпецле с сыром',
		foods: ['spaetzle#kaesespaetzle', 'Eier-Frischteigwaren Spätzle mit Käse (Käsespätzle)'],
	},
	{ terms: 'Lasagne, Lasagne Bolognese, lasagna, лазанья', foods: ['lasagne#bolognese'] },
	{
		terms: 'Gemüselasagne, Gemüse Lasagne, Spinatlasagne, vegetarische Lasagne, vegetable lasagne, vegetable lasagna, veggie lasagne, veggie lasagna, vegetarian lasagne, spinach lasagne, овощная лазанья',
		foods: ['lasagne#gemuese'],
	},
	{
		terms: 'Spaghetti Bolognese, Nudeln Bolognese, Pasta Bolognese, Bolognese, spaghetti bolognaise, спагетти болоньезе, паста болоньезе, макароны по флотски',
		foods: ['Eierteigwaren mit Bologneser Sauce'],
	},
	{
		terms: 'Spaghetti Carbonara, Nudeln Carbonara, Pasta Carbonara, Carbonara, спагетти карбонара, паста карбонара',
		foods: ['Eierteigwaren mit Carbonara Sauce'],
	},
	{
		terms: 'Nudeln mit Tomatensoße, Nudeln mit Tomatensauce, Spaghetti mit Tomatensoße, pasta with tomato sauce, макароны с томатным соусом',
		foods: ['Eierteigwaren mit Tomatensauce (aus frischen Tomaten)'],
	},
	{
		terms: 'Nudeln mit Käsesoße, macaroni and cheese, mac and cheese, макароны с сыром',
		foods: ['Eierteigwaren mit vier Käsesorten'],
	},
	{
		terms: 'Nudelauflauf, pasta bake, запеканка из макарон',
		foods: ['Auflauf aus Teigwaren eifrei, mit Kochschinken'],
	},
	{
		terms: 'Nudelsalat, pasta salad, салат с макаронами',
		foods: ['Salat aus Eierteigwaren, würzig, mit Mayonnaise, gestreckt mit Joghurt'],
	},
	{
		terms: 'gebratene Nudeln, Asia Nudeln, fried noodles, chow mein, жареная лапша',
		foods: ['gebratene-nudeln#gemuese'],
	},
	{
		terms: 'gebratener Reis, Bratreis, Eierreis, fried rice, жареный рис',
		foods: ['Reis poliert, gekocht, gebraten ohne Fett (Pfanne)'],
	},

	// Kartoffeln
	{
		terms: 'Folienkartoffel, Ofenkartoffel, Ofenkartoffeln, Backkartoffel, baked potato, jacket potato, запечённый картофель',
		foods: ['Folienkartoffeln gebacken'],
	},
	{
		terms: 'Bratkartoffeln, Röstkartoffeln, roast potatoes, fried potatoes, жареная картошка, жареный картофель',
		foods: ['bratkartoffeln'],
	},
	{
		terms: 'Kartoffelpüree, Kartoffelbrei, Kartoffelstampf, Püree, mashed potatoes, mashed potato, пюре, картофельное пюре',
		foods: ['kartoffelpueree#klassisch'],
	},
	{
		terms: 'Kartoffelpuffer, Reibekuchen, Reiberdatschi, potato pancake, potato pancakes, hash browns, драники, деруны, картофельные оладьи',
		foods: ['Kartoffelpuffer/Reibekuchen, gebraten'],
	},
	{
		terms: 'Süßkartoffelpommes, Süßkartoffel Pommes, sweet potato fries, картофель фри из батата',
		foods: ['Batate/Süßkartoffel, frittiert, gesalzen'],
	},
	{
		terms: 'Wedges, Kartoffelecken, Kartoffelspalten, Kartoffelwedges, Country Potatoes, potato wedges, картофель по деревенски',
		foods: ['kartoffelecken'],
	},
	{
		terms: 'Knödel, Klöße, Kloß, Kartoffelknödel, Kartoffelklöße, Kartoffelkloß, potato dumpling, potato dumplings, кнедлики',
		foods: ['kloesse-knoedel#kartoffel'],
	},
	{ terms: 'Semmelknödel, Brotknödel, bread dumpling, bread dumplings', foods: ['kloesse-knoedel#semmel'] },
	{ terms: 'dumplings', foods: ['kloesse-knoedel#?', 'pelmeni'] },

	// Suppen und Salate
	{ terms: 'Suppe, Eintopf, soup, stew, суп', foods: ['cremesuppe-eintopf#?'] },
	{
		terms: 'Kartoffelsuppe, potato soup, картофельный суп',
		foods: ['cremesuppe-eintopf#kartoffel-kuerbis', 'Kartoffelsuppe mit Gemüsebrühe'],
	},
	{
		terms: 'Kürbissuppe, Kürbiscremesuppe, pumpkin soup, тыквенный суп',
		foods: ['cremesuppe-eintopf#kartoffel-kuerbis', 'Kürbiscremesuppe'],
	},
	{
		terms: 'Linsensuppe, Linseneintopf, lentil soup, lentil stew, чечевичный суп',
		foods: ['cremesuppe-eintopf#huelsenfrucht', 'Linsen-Eintopf mit Suppengemüse'],
	},
	{
		terms: 'Erbsensuppe, Erbseneintopf, pea soup, гороховый суп',
		foods: ['cremesuppe-eintopf#huelsenfrucht', 'Erbsensuppe mit Gemüsebrühe und Suppengrün'],
	},
	{ terms: 'Tomatensuppe, Tomatencremesuppe, tomato soup, томатный суп', foods: ['cremesuppe-eintopf#tomate'] },
	{
		terms: 'Brühe, klare Brühe, Bouillon, Hühnerbrühe, Gemüsebrühe, broth, stock, бульон',
		foods: ['cremesuppe-eintopf#klar'],
	},
	{ terms: 'Gemüsesuppe, vegetable soup, овощной суп', foods: ['Gemüsesuppe'] },
	{
		terms: 'Salat, gemischter Salat, grüner Salat, Blattsalat, Beilagensalat, salad, green salad, side salad, салат, овощной салат',
		foods: ['Gemischter Salat mit Essigmarinade', 'Kopfsalat mit Essigmarinade'],
	},

	// Herzhaftes
	{
		terms: 'Schnitzel, Wiener Schnitzel, Schweineschnitzel, breaded schnitzel, шницель',
		foods: ['schnitzel#paniert'],
	},
	{ terms: 'Schnitzel natur, Naturschnitzel, unpaniertes Schnitzel', foods: ['schnitzel#natur'] },
	{
		terms: 'Bratwurst, Rostbratwurst, sausage, sausages, grilled sausage, колбаски, жареная колбаска',
		foods: ['Bratwurst gebraten', 'bratwurst-broetchen#bratwurst'],
	},
	{
		terms: 'Bratwurst im Brötchen, Bratwurst mit Brötchen, sausage in a roll',
		foods: ['bratwurst-broetchen#bratwurst'],
	},
	{ terms: 'Currywurst', foods: ['bratwurst-broetchen#nur-currywurst', 'Currywurst mit Curryketchup'] },
	{ terms: 'Currywurst mit Brötchen', foods: ['bratwurst-broetchen#currywurst-sauce'] },
	{ terms: 'Currywurst mit Pommes, Currywurst Pommes', foods: ['Currywurst mit Pommes frites'] },
	{ terms: 'Wurst, Fleischwurst, Lyoner, Aufschnitt, cold cuts, колбаса', foods: ['Fleischwurst'] },
	{
		terms: 'Backfisch, Bierteigfisch, battered fish, рыба в кляре',
		foods: ['Seelachs im Backteig, tiefgefroren, gebraten ohne Fett (Ofen)'],
	},
	{ terms: 'Fischstäbchen, fish fingers, fish sticks, рыбные палочки', foods: ['fischstaebchen'] },
	{
		terms: 'Chicken Nuggets, Nuggets, Hähnchen Nuggets, chicken nugget, McNuggets, наггетсы, куриные наггетсы',
		foods: ['chicken-nuggets'],
	},
	{
		terms: 'Frikadelle, Frikadellen, Bulette, Fleischpflanzerl, Fleischküchle, meatball, meatballs, котлета, котлеты, фрикадельки',
		foods: ['Frikadellen gebraten'],
	},
	{ terms: 'Schaschlik, шашлык, shashlik', foods: ['Schaschlik (mit Schweinefleisch) gegrillt'] },
	{ terms: 'Chili con Carne, Chili, чили кон карне', foods: ['Chili con carne (mit Rinderhackfleisch)'] },
	{
		terms: 'Döner, Döner Kebab, Kebab, Kebap, doner, doner kebab, шаурма, шаверма, кебаб',
		foods: ['doener-kebab#fladenbrot'],
	},
	{
		terms: 'Dönerteller, Döner Teller, Döner ohne Brot, kebab plate, kebab without bread',
		foods: ['doener-kebab#teller-ohne'],
	},
	{ terms: 'Dönerbox, Döner Box, kebab box', foods: ['doener-kebab#doenerbox'] },
	{
		terms: 'Dürüm, Yufka, Dürüm Döner, Wrap, chicken wrap, durum, дюрюм, ролл с курицей',
		foods: ['dueruem-lahmacun#dueruem'],
	},
	{ terms: 'Lahmacun, türkische Pizza, turkish pizza, лахмаджун', foods: ['dueruem-lahmacun#lahmacun-pur'] },
	{ terms: 'Burger, Cheeseburger, burgers, бургер, чизбургер', foods: ['burger#cheeseburger'] },
	{ terms: 'Hamburger, гамбургер', foods: ['burger#hamburger'] },
	{
		terms: 'Veggieburger, Veggie Burger, vegetarischer Burger, Chickenburger, Chicken Burger, veggie burgers, чикенбургер',
		foods: ['burger#chicken-veggie'],
	},
	{ terms: 'Hotdog, Hot Dog, хот дог', foods: ['Hot Dog'] },
	{ terms: 'Sushi, Maki, Nigiri, суши, роллы', foods: ['sushi#maki-nigiri'] },
	{ terms: 'Sashimi, сашими', foods: ['sushi#sashimi'] },
	{
		terms: 'Spiegelei, Rührei, Eier, Ei, egg, eggs, boiled egg, fried egg, scrambled eggs, яйцо, яйца, яичница, омлет',
		foods: ['ei'],
	},
	{ terms: 'Ketchup, Tomatenketchup, кетчуп', foods: ['Tomatenketchup'] },
	{ terms: 'Mayonnaise, Mayo, майонез', foods: ['Mayonnaise (Fertigprodukt)'] },
	{
		terms: 'Speisestärke, Maisstärke, Stärke, cornstarch, corn starch, крахмал, кукурузный крахмал',
		foods: ['Mais Stärke'],
	},
	{
		terms: 'Kartoffelstärke, Kartoffelmehl, potato starch, картофельный крахмал',
		foods: ['Kartoffelstärke (Kartoffelmehl)'],
	},
	{ terms: 'Apfelmus, apple sauce, applesauce, яблочное пюре', foods: ['Apfelmus'] },

	// Osteuropa
	{ terms: 'Pelmeni, пельмени', foods: ['pelmeni'] },
	{ terms: 'вареники, Wareniki, Pierogi, varenyky, vareniki, pierogies', foods: ['wareniki#?'] },
	{
		terms: 'вареники с картошкой, вареники с картофелем, Wareniki mit Kartoffeln, potato pierogi',
		foods: ['wareniki#kartoffel'],
	},
	{ terms: 'вареники с творогом, Wareniki mit Quark, cheese pierogi', foods: ['wareniki#quark'] },
	{ terms: 'вареники с вишней, Wareniki mit Kirschen, cherry pierogi', foods: ['wareniki#kirsche'] },
	{ terms: 'блины, блин, Bliny, blini, оладьи', foods: ['bliny#natur', 'pfannkuchen#natur'] },
	{ terms: 'блины с творогом, Bliny mit Quark', foods: ['bliny#quark'] },
	{ terms: 'блины с вареньем, блины со сгущёнкой, Bliny mit Marmelade', foods: ['bliny#marmelade'] },
	{ terms: 'пирожки, пирожок, Piroschki, Piroggen, pirozhki', foods: ['piroschki#?'] },
	{ terms: 'пирожки с картошкой, Piroschki mit Kartoffeln', foods: ['piroschki#kartoffel'] },
	{
		terms: 'пирожки с капустой, пирожки с мясом, Piroschki mit Fleisch, Piroschki mit Kohl',
		foods: ['piroschki#kohl-fleisch'],
	},
	{ terms: 'пирожки с яблоками, пирожки с вишней, Piroschki mit Apfel', foods: ['piroschki#apfel-kirsche'] },
	{ terms: 'борщ, Borschtsch, borscht', foods: ['borschtsch', 'Borschtsch (Rote-Bete-Suppe)'] },
	{ terms: 'плов, Pilaw, pilaf', foods: ['plov'] },

	// Obst und Gemüse
	{ terms: 'Trauben, Weintrauben, grapes, grape, виноград', foods: ['weintrauben'] },
	{ terms: 'Äpfel, Apfel, apple, apples, яблоко, яблоки', foods: ['apfel'] },
	{
		terms: 'Heidelbeere, Heidelbeeren, Blaubeere, Blaubeeren, blueberry, blueberries, черника, голубика',
		foods: ['Heidelbeere roh'],
	},
	{ terms: 'Himbeere, Himbeeren, raspberry, raspberries, малина', foods: ['Himbeere roh'] },
	{ terms: 'Kirsche, Kirschen, Süßkirschen, cherry, cherries, вишня, черешня', foods: ['kirschen'] },
	{ terms: 'Pflaume, Pflaumen, plum, plums, слива, сливы', foods: ['Pflaume roh'] },
	{ terms: 'Melone, Honigmelone, melon, honeydew melon, дыня', foods: ['Honigmelone roh'] },
	{
		terms: 'Pilz, Pilze, Champignons, mushroom, mushrooms, гриб, грибы, шампиньоны',
		foods: ['Champignon gebraten ohne Fett (Pfanne)', 'Champignon roh'],
	},
	{ terms: 'Zwiebel, Zwiebeln, onion, onions, лук, репчатый лук', foods: ['Speisezwiebel roh'] },
	{
		terms: 'Weißkohl, Kohl, cabbage, white cabbage, капуста, белокочанная капуста',
		foods: ['Weißkohl gekocht', 'Weißkohl roh'],
	},
	{ terms: 'Rote Bete, Rote Beete, beetroot, beets, свёкла', foods: ['Rote Rübe/Rote Bete, gekocht'] },
	{ terms: 'Kürbis, pumpkin, squash, тыква', foods: ['Kürbis Hokkaido (C. maxima) gekocht'] },
	{ terms: 'Mango, mangoes, манго', foods: ['Mango roh'] },
	{ terms: 'Senf, mustard, горчица', foods: ['Senf mittelscharf', 'Senf scharf', 'Senf süß'] },
	{ terms: 'Schinken, Kochschinken, ham, cooked ham, ветчина', foods: ['Schwein Kochschinken, Kochpökelware'] },
	{ terms: 'Mozzarella, моцарелла', foods: ['Mozzarella mind. 45 % Fett i. Tr.'] },
	{ terms: 'Frischkäse, cream cheese, сливочный сыр', foods: ['Frischkäsezubereitung Natur, mind. 60 % Fett i. Tr.'] },
	{ terms: 'Paniermehl, Semmelbrösel, breadcrumbs, панировочные сухари', foods: ['Paniermehl/Semmelbrösel/Semmelmehl'] },
	{ terms: 'Pizza Salami, Salamipizza, salami pizza, пицца салями', foods: ['Pizza Salame (mit Tomatensauce, Mozzarella, Salami, Oliven, Peperoni)'] },
];
