"""Label sets from openfoodfacts/nutrient-detection-layout (photos and annotations CC BY-SA 3.0).

Every photo carries values that people tagged on the photo itself, so the reference is what is printed
and not what the product database says. Writes .cache/off-bench-layout-de (German tables) and
.cache/off-bench-layout-cyr (labels with Cyrillic text) and .cache/off-bench-layout-de-rest, readable by `npm run bench:ocr -- --set=...`.
Products of the other benchmark sets are left out.

Usage (needs pyarrow and pillow): python -I extract-layout-labels.py <dir with *.parquet> <.cache> [limit]
"""
import glob, io, json, os, random, re, statistics, sys
import pyarrow.parquet as pq
from PIL import Image

SOURCE, CACHE = sys.argv[1], sys.argv[2]
LIMIT = int(sys.argv[3]) if len(sys.argv) > 3 else 200
# Index in the dataset's class list, "B-" and "I-"
TAGS = {'khPer100g': (37, 38), 'sugar': (17, 18), 'khServing': (59, 60)}


def tagged_number(row, tags):
    """First tagged value; None unless it is one plain number."""
    parts = []
    for token, tag in zip(row['tokens'], row['ner_tags']):
        if tag == tags[0] and parts:
            break
        if tag in tags:
            parts.append(token)
    text = ''.join(parts).replace(',', '.').replace('·', '.')
    match = re.fullmatch(r'[^\d<]*(\d{1,3}(?:\.\d{1,2})?)\.?\s*(?:g|gr|г)?[^\d]*', text)
    return float(match[1]) if match else None


def hardness(row, image):
    heights = [min(b[3] - b[1], b[2] - b[0]) for b, t in zip(row['bboxes'], row['tokens']) if len(t) > 3]
    tall = [b[3] - b[1] > b[2] - b[0] for b, t in zip(row['bboxes'], row['tokens']) if len(t) > 4]
    text_height = statistics.median(heights) if heights else 0  # in thousandths of the photo
    return {'rotated': bool(tall) and sum(tall) > len(tall) / 2, 'textHeight1000': text_height}


known = set()
for path in glob.glob(os.path.join(CACHE, 'off-bench*', 'manifest.json')):
    if '-layout-' not in path:
        with open(path) as file:
            known.update(str(item['code']) for item in json.load(file)['items'])

sets = {'layout-de': [], 'layout-cyr': []}
skipped = {'known': 0, 'no-number': 0}
for path in sorted(glob.glob(os.path.join(SOURCE, '*.parquet'))):
    for batch in pq.ParquetFile(path).iter_batches(batch_size=64):
        for row in batch.to_pylist():
            text = ' '.join(row['tokens']).lower()
            cyrillic, latin = len(re.findall('[а-яё]', text)), len(re.findall('[a-zà-ÿß]', text))
            german = 'kohlenhydrate' in text
            if not row['meta']['checked'] or not (german or cyrillic > 20):
                continue
            code = row['meta']['barcode']
            if code in known:
                skipped['known'] += 1
                continue
            value = tagged_number(row, TAGS['khPer100g'])
            if value is None or value > 100:
                skipped['no-number'] += 1
                continue
            known.add(code)
            name = 'layout-cyr' if cyrillic > 20 else 'layout-de'
            sets[name].append((row, value, cyrillic, latin))

for rows in sets.values():
    random.Random(7).shuffle(rows)
# The rest of the German labels stays unseen until rules are final
sets['layout-de-rest'] = sets['layout-de'][LIMIT:]
sets['layout-de'] = sets['layout-de'][:LIMIT]
for name, rows in sets.items():
    target = os.path.join(CACHE, f'off-bench-{name}')
    os.makedirs(os.path.join(target, 'images'), exist_ok=True)
    items = []
    for row, value, cyrillic, latin in rows:
        meta = row['meta']; code = meta['barcode']
        image = Image.open(io.BytesIO(row['image']['bytes']))
        item_id = f"{code}-{meta['image_id']}"
        file = f'images/{re.sub(r"[^A-Za-z0-9_-]", "_", item_id)}.jpg'
        image.convert('RGB').save(os.path.join(target, file), quality=95)
        items.append({
            'id': item_id, 'code': meta['barcode'], 'bucket': name, 'type': 'nutrition',
            'groundTruth': {'carbohydrates100g': value, 'sugars100g': tagged_number(row, TAGS['sugar'])},
            'letters': {'cyrillic': cyrillic, 'latin': latin}, **hardness(row, image),
            'imageUrl': meta['image_url'], 'license': 'CC BY-SA 3.0',
            'localPath': f'.cache/off-bench-{name}/{file}',
        })
    with open(os.path.join(target, 'manifest.json'), 'w') as file:
        json.dump({'source': 'https://huggingface.co/datasets/openfoodfacts/nutrient-detection-layout',
                   'license': 'CC BY-SA 3.0', 'items': items}, file, ensure_ascii=False, indent=1)
    print(name, len(items), 'of', len(rows), 'rotated', sum(i['rotated'] for i in items))
print(skipped)
