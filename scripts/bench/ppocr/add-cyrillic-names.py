"""Teaches a frozen copy of the table reader Cyrillic nutrient names and units (see freeze-app.sh)."""
import os, sys


def patch(name, pairs):
    path = os.path.join(sys.argv[1], name)
    with open(path, encoding='utf8') as file:
        text = file.read()
    for old, new in pairs:
        assert text.count(old) == 1, (name, old, text.count(old))
        text = text.replace(old, new)
    with open(path, 'w', encoding='utf8') as file:
        file.write(text)


def names(words):
    return ''.join(f"'{word}', " for word in words.split())


patch('tableLayout.ts', [("  'nutritionnelles',\n];", "  'nutritionnelles',\n  " + names(
    'пищевая ценность энергетическая калорийность энергия белки белок белков жиры жиров углеводы углеводов '
    'сахара сахаров насыщенные клетчатка волокна ккал поживна цінність енергетична білки жири вуглеводи цукри '
    'хранителна стойност енергия мазнини въглехидрати захари белтъци белтъчини протеини ақуыз майлар көмірсулар') + "\n];")])
patch('tableNutrients.ts', [
    ("    'углеводы',\n", "    " + names('углеводы углеводов углевод вуглеводи вуглеводів въглехидрати көмірсулар көмірсу бялуглеводы вугляводы') + "\n"),
    ("    'сахара',\n", "    " + names('сахара сахаров сахар цукри цукрів захари захар') + "\n"),
    ("    'жиры',\n", "    " + names('жиры жиров жир жири жирів мазнини майлар тлушчы') + "\n"),
    ("    'белки',\n", "    " + names('белки белков белок білки білків белтъци белтъчини протеини ақуыздар ақуыз бялкі') + "\n"),
    ("    'błonnik',\n", "    'błonnik', " + names('волокна клетчатка клетчатки клітковина влакнини') + "\n"),
    ("'энергетическая']", "'энергетическая', " + names('калорийность калорийности энергия енергетична енергійна калорійність енергия енергийна') + "]"),
    ("    'salz',\n", "    'salz', " + names('соль соли сіль сол насыщенные насыщенных насичені наситени ненасыщенные трансжиров натрий') + "\n"),
])
patch('labelTable.ts', [
    (r"[\dOoIl.,]*(?:g|q|gr)?[)", r"[\dOoIlОо.,]*(?:g|q|gr|г|гр|r)?[)"),
    (r"/^(?:g|q|9|8|gr)[\]|]?$/u", r"/^(?:g|q|9|8|gr|г|гр|r)[\]|]?$/u"),
    ("!/[gq]/.test(last.text)", "!/[gqгr]/.test(last.text)"),
    (".replace(/[Oo]/g, '0')\n    .replace(/[lI]/g", ".replace(/[OoОо]/g, '0')\n    .replace(/(\\d\\s*)(?:гр|г|r)$/, '$1g')\n    .replace(/[lI]/g"),
    (r"[gq¢980]|\s*m[l1I|]?)?", r"[gqгr¢980]|гр|\s*(?:m[l1I|]?|мл))?"),
    (r"(?:g|9|ml)\b/u", r"(?:g|9|ml|г|мл)(?!\p{L})/u"),
    ("const KCAL = 'k[ce]a[l1I|]';", "const KCAL = '(?:k[ce]a[l1I|]|[кk][кk][аa]л)';"),
    (r"k[jJcC])/g", r"(?:k[jJcC]|[кk][Дд]ж|ккал))/g"),
])
