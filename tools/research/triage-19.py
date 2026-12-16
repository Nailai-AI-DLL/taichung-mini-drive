"""Separate raster exceptions from actionable single-road sections at the 18E pin."""
import csv
import json
from collections import Counter
from pathlib import Path

out = Path('docs/qa/taichung-19')
out.mkdir(exist_ok=True)
def read(path):
    with open(path, encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))

rows = read(out.parent/'taichung-18/section-candidates.csv')
ways = {w['id']: w.get('tags', {}) for w in json.loads(Path(
    'data/osm/raw/range-a/range-a_area.json').read_text())['elements'] if w['type'] == 'way'}
assert len(rows) == len({r['id'] for r in rows}) == 518
for r in rows:
    tags = ways.get(int(r['osmId'] or 0), {})
    r['bridge'] = tags.get('bridge', '')
    if r['id'] in ('97822', '100158'):
        group = 'vector-within-2'
    elif r['bridge'] not in ('', 'no') or tags.get('layer','0') != '0' or tags.get('tunnel','no') != 'no':
        group = 'structure'
    elif r['group'] in ('mixed','gaps') or r['matches'] != '1' or r['gaps'] != '0':
        group = 'resolve-geometry'
    elif not tags or r['name'] != 'same' or r['stationsOver2'] != '3':
        group = 'verify-source'
    elif abs(float(r['centre'])) > 2 or r['id'] == '12068':
        group = 'verify-axis-lanes'
    else:
        group = 'inspect-ground'
    r['queue'] = group

with (out/'triage.csv').open('w', newline='') as f:
    writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
print(Counter(r['queue'] for r in rows))

# Keep the unchanged historical measurements for the remaining paired rows.
comparison = out/'comparison.json'
if comparison.exists():
    diff = json.loads(comparison.read_text())
    assert not diff['newErrors'] and diff['before']['above2'] == len(rows)
    fixed = set(diff['fixed'])
    pending = [r for r in rows if int(r['id']) not in fixed]
    assert len(pending) == diff['after']['above2']
    assert all(c['id'] in fixed for c in diff['changed'])
    with (out/'remaining.csv').open('w', newline='') as f:
        writer = csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        writer.writeheader()
        writer.writerows(pending)
    print(Counter(r['queue'] for r in pending))
