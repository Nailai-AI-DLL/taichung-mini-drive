"""Keep structural flags separate from the ground road vector envelope."""
import csv
import json
import sys
from pathlib import Path

out = Path('docs/qa/taichung-19')
source = Path(sys.argv[1])
def read(p):
    with p.open(encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))

def save(name, rows):
    with (out/name).open('w',newline='') as f:
        w = csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)

vectors = {int(r['id']):r for r in read(source/'wide-vector.csv')}
wide = []
for r in json.loads((source/'wide-sources.json').read_text()):
    if not r['current'] or r['current']['consistent'] != '1' or r['nominal'] < 40:
        continue
    v = vectors[r['id']]
    assert [s['d'] for s in r['sections']] == [-6,0,6]
    for s in r['sections']:
        ways = [w for w in s['ways'].values() if w['ap']]
        # Widths ordered along the normal. Do not infer a legal speed class from position.
        spans = sorted((a,b) for a,b in s['ap'])
        widths = [round(b-a,3) for a,b in spans]
        wide.append(dict(id=r['id'],road=r['road'],station=s['d'],vectorError=v['error'],
                         asphaltBands=len(spans),bandWidths=widths,
                         medianWidths=[round(b-a,3) for a,b in s['med']],
                         junction=bool(s['junc']),sameName=sum(w['name']==r['road'] for w in ways),
                         otherWays='|'.join(sorted({w['name'] or '?' for w in ways if w['name']!=r['road']}))))
assert len(wide)==417
save('divided.csv',wide)
raw=json.loads(Path('data/osm/raw/range-a/range-a_area.json').read_text())
tags={str(w['id']):w.get('tags',{}) for w in raw['elements'] if w['type']=='way'}
roads=json.loads(Path('public/map/range-a/index.json').read_text())['roads']
structures=[]
for r in read(out/'triage.csv'):
    if r['queue']!='structure':
        continue
    t=tags[r['osmId']]
    pieces=[w for w in roads if str(w['osmId'])==r['osmId']]
    structures.append(dict(id=r['id'],road=r['road'],osmId=r['osmId'],delta=r['delta'],
                           bridge=r['bridge'],tunnel=t.get('tunnel',''),layer=t.get('layer',''),
                           pieces=len(pieces),heightTagged=sum(bool(w.get('elev') or w.get('layer')) for w in pieces)))
assert len(structures)==31
save('structures.csv',structures)
print('stations with median',sum(bool(r['medianWidths']) for r in wide),'four or more bands',sum(r['asphaltBands']>=4 for r in wide))
