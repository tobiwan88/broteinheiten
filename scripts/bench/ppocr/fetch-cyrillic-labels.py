"""Labels with Cyrillic text from Open Food Facts -> .cache/off-bench-ru (photos CC BY-SA 3.0, data ODbL).

The products come from the official bulk export, because the search API asks for an account:
https://huggingface.co/datasets/openfoodfacts/product-database (food.parquet, 7.9 GB). The reference
is the product database, not the photo: values that differ on the pack belong in printed-cyrillic.json.

Usage (needs duckdb): python -I fetch-cyrillic-labels.py <food.parquet> <.cache>
"""
import json, os, random, sys, time, urllib.request
import duckdb

DUMP, CACHE = sys.argv[1], sys.argv[2]
TARGETS = {'nutrition_ru': 170, 'nutrition_uk': 25, 'nutrition_bg': 25, 'nutrition_kk': 15, 'ingredients_ru': 25}
KEYS = ','.join(f"'{key}'" for key in TARGETS)
UA = {'User-Agent': 'food-label-ocr-benchmark/1.0'}

rows = duckdb.sql(f"""
  select code, product_name[1].text, nutrition_data_per, categories_tags,
    list_filter(images, lambda x: x.key in ({KEYS})),
    list_filter(nutriments, lambda x: x.name in ('carbohydrates', 'sugars', 'fat', 'proteins', 'energy-kcal'))
  from read_parquet('{DUMP}') where len(list_filter(images, lambda x: x.key in ({KEYS}))) > 0
  order by code""").fetchall()
random.Random(11).shuffle(rows)


def photo_url(code, key, rev):
    code = code.zfill(13)
    folder = f'{code[:3]}/{code[3:6]}/{code[6:9]}/{code[9:]}'
    return f'https://images.openfoodfacts.org/images/products/{folder}/{key}.{rev}.full.jpg'


target = os.path.join(CACHE, 'off-bench-ru')
os.makedirs(os.path.join(target, 'images'), exist_ok=True)
items, used = [], set()
for key, wanted in TARGETS.items():
    count = 0
    for code, name, per, categories, images, nutriments in rows:
        if count == wanted:
            break
        photo = {image['key']: image for image in images}.get(key)
        # At most three products of one manufacturer
        maker = code[:7]
        if not photo or code in used or sum(i['code'][:7] == maker for i in items) >= 3:
            continue
        values = {n['name']: n['100g'] for n in nutriments or []}
        carbs = values.get('carbohydrates')
        is_table = key.startswith('nutrition')
        if (photo['sizes']['full'] or {}).get('w', 0) < 400 or not photo['rev']:
            continue
        if is_table and (carbs is None or not 0 <= carbs <= 100):
            continue
        # Without its own nutrition photo the ingredients photo may show the table as well
        if not is_table and not any(i['key'] == 'nutrition_ru' and i['imgid'] != photo['imgid'] for i in images):
            continue
        item_id = f'{code}-{key}'
        file = f'images/{item_id}.jpg'
        url = photo_url(code, key, photo['rev'])
        if not os.path.exists(os.path.join(target, file)):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as response:
                    data = response.read()
            except OSError as error:
                print('skip', url, error)
                continue
            if data[:3] != b'\xff\xd8\xff':
                continue
            with open(os.path.join(target, file), 'wb') as out:
                out.write(data)
            time.sleep(0.2)
        used.add(code)
        count += 1
        items.append({
            'id': item_id, 'code': code, 'productName': name, 'bucket': key,
            'type': 'nutrition' if is_table else 'ingredients',
            'isLiquid': per == '100ml' or 'en:beverages' in (categories or []),
            'groundTruth': {'carbohydrates100g': round(carbs, 2) if is_table else None,
                            'fat': values.get('fat'), 'proteins': values.get('proteins'), 'kcal': values.get('energy-kcal')},
            'imageUrl': url, 'license': 'CC BY-SA 3.0', 'localPath': f'.cache/off-bench-ru/{file}',
        })
    print(key, count)
with open(os.path.join(target, 'manifest.json'), 'w') as out:
    json.dump({'source': 'https://huggingface.co/datasets/openfoodfacts/product-database',
               'license': 'photos CC BY-SA 3.0, data ODbL', 'items': items}, out, ensure_ascii=False, indent=1)
