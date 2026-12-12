"""Recheck both outside edges and gap sensitivity, preserving the 4A cohort."""
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path
from statistics import median

source, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)
with source.open() as f:
    sections = [json.loads(line) for line in f]
wide = [p for p in sections if p['nominal'] >= 40]
assert len({p['id'] for p in sections}) == len(sections)


def delta(s, sign):
    street, ref = s['street'], s['ref']
    return (street[0]-ref[0])/2 + sign*(street[1]-ref[1])


def gap_width(samples, gap):
    spans = [s['sensitivity'][gap] for s in samples]
    if all(spans):
        widths = [v[0] for v in spans]
        if max(widths)-min(widths) <= 1.5:
            return median(widths)
    return None


def record(p):
    samples = p['samples']
    mid = samples[1]
    heading = math.degrees(math.atan2(p['dx'], -p['dz'])) % 360
    row = dict(id=p['id'], road=p['road'], district=p['district'], x=round(mid['x'], 2),
               z=round(mid['z'], 2), heading=round(heading, 2), nominal=p['nominal'], status=p['status'])
    if any(not s['ref'] or not s['street'] for s in samples):
        return row
    ref = [s['ref'][0] for s in samples]
    widths = [s['street'][0] for s in samples]
    diffs = [w-r for w, r in zip(widths, ref)]
    d = median(widths)-median(ref)
    row.update(gov=median(ref), game=median(widths), error=d,
               left=median(delta(s, 1) for s in samples),
               right=median(delta(s, -1) for s in samples),
               centre=median(s['street'][1] for s in samples)-median(s['ref'][1] for s in samples),
               min_game=min(widths), max_game=max(widths),
               stations_over_2=sum(abs(v)>2 and v*d>0 for v in diffs),
               gap1=gap_width(samples, '1'), gap3=gap_width(samples, '3'), gap5=gap_width(samples, '5'))
    return row


rows = [record(p) for p in wide]
usable = [r for r in rows if r['status']=='ok']
issues = [r for r in usable if abs(r['error'])>2]
# 64709 fell out of the matched cohort. Keep it visible even when unstable.
focus = sorted(issues, key=lambda r: -abs(r['error']))
focus += [r for r in rows if r['id']==64709 and r not in focus]
summary = dict(eligible_straight=Counter(p['status'] for p in sections),
               wide_straight=Counter(r['status'] for r in rows),
               above_2=len(issues), all_three=sum(r['stations_over_2']==3 for r in issues),
               within_2_but_edge_above_2=[r['id'] for r in usable if abs(r['error'])<=2
                                          and max(abs(r['left']),abs(r['right']))>2],
               changed_with_1m_gap=[r['id'] for r in usable if r['gap1']!=r['game']])
with (output/'wide-edges.csv').open('w', encoding='utf-8-sig', newline='') as f:
    writer = csv.DictWriter(f, fieldnames=list(usable[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(focus + [r for r in rows if r not in focus])
print(json.dumps(summary, ensure_ascii=False))

# Approach on the right-hand asphalt within the selected sections.
# These views show context only. Do not estimate distances from perspective pixels.
shots = []
for r in focus:
    a = math.radians(r['heading'])
    for mode, distance, height, aim in [('over', 24, 56, 0), ('street', 17, 2.65, 2)]:
        if mode == 'street' and r['id'] not in (12446,12471,100158,7197,64709):
            continue
        offset = 0 if mode == 'over' else {12446: 2.6, 12471: 2.6, 100158: 9, 7197: 9, 64709: 6}[r['id']]
        x = r['x']-math.sin(a)*distance + math.cos(a)*offset
        z = r['z']+math.cos(a)*distance + math.sin(a)*offset
        shots.append([f"{r['id']}-{mode}", round(x,3), round(z,3), height, r['heading'], distance, aim])
(output/'views.json').write_text(json.dumps(shots, separators=(',', ':')).replace('],[', '],\n[')+'\n')
