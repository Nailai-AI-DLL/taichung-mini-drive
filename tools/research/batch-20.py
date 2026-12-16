"""Screen 19E ground candidates against the frozen road skeleton and matched facades."""
import csv
import json
import math
import sys
from collections import defaultdict, Counter
from pathlib import Path

out = Path('docs/qa/taichung-20')
def rows(path):
    with open(path,encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))

roads=defaultdict(list)
for road in json.loads(Path(sys.argv[1]).read_text())['roads']:
    roads[road['osmId']].append(road)
walls=defaultdict(list)
for r in rows(sys.argv[2]):
    walls[int(r['id'])].append(r)

source=json.loads(Path('data/osm/raw/range-a/range-a_area.json').read_text())
node_counts={w['id']:len(w.get('nodes',[])) for w in source['elements'] if w['type']=='way'}

def propose(r):
    key=int(r['osmId'])
    ref=int(r['id'])
    if len(roads[key])!=1:
        return 'multiple-pieces'
    w=roads[key][0]
    if w.get('layer') or w.get('elev') or 'ls' in w or w['oneway'] or w['widthFrom']=='override':
        return 'protected'
    if not -5<=float(r['delta'])<-2:
        return 'review-width'
    if w['highway'] not in ('service','residential','unclassified','tertiary'):
        return 'arterial'
    width=w['width']
    if width<5 and w['widthFrom']=='default':
        width=min(6,float(r['gov'])-1)
    if width<5*(w.get('lanes') or 1):
        return 'lane-conflict'
    walk=round((float(r['gov'])-width-0.75)/2,2)
    if not max(.5,w['sidewalk'])<=walk<=4.5:
        return 'edge-limit'
    x,z=float(r['x']),float(r['z'])
    pts=w['pts']
    options=[]
    for i in range(0,len(pts)-2,2):
        a,b,c,d=[v/10 for v in pts[i:i+4]]
        length=math.hypot(c-a,d-b)
        if not length:continue
        dx,dz=(c-a)/length,(d-b)/length
        station=(x-a)*dx+(z-b)*dz
        offset=(z-b)*dx-(x-a)*dz
        if 14<=station<=length-14 and abs(offset)<=3:
            options.append((i,offset,length))
    if len(options)!=1:return 'junction-or-bend'
    i,offset,length=options[0]
    if length>150:return 'long-span'
    sides=walls[ref]
    if len(sides)!=2 or not any(t['category']=='same' for t in sides):
        return 'missing-walls'
    if any(t['category']=='same' and min(float(t['gapDiff']),float(t['refGap']))<0 for t in sides):
        return 'wall-conflict'
    if abs(offset) > 2.1:return "axis-review"
    if node_counts.get(key)!=len(pts)//2:
        return 'clipped-source'
    return dict(osmId=key,name=w['name'],refs=[ref],start=pts[i:i+2],end=pts[i+2:i+4],
                before=[w['width'],w['sidewalk']],after=[width,walk],shift=round(offset*.8,2),
                source=dict(highway=w['highway'],lanes=w.get('lanes'),widthFrom=w['widthFrom'],via=[]))

cases=[r for r in rows('docs/qa/taichung-19/remaining.csv') if r['queue']=='inspect-ground']
assert len(cases)==len({r['id'] for r in cases})==90
report=[]
for r in cases:
    p=propose(r)
    report.append(dict(id=int(r['id']),road=r['road'],reason=p if isinstance(p,str) else 'preview',
                       profile=p if isinstance(p,dict) else None))
(out/'batch.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(Counter(r['reason'] for r in report))
for r in report:
    if r['profile']:
        p=r['profile']
        print(r['id'],p['name'],p['osmId'],p['before'],p['after'],p['shift'])
