"""Evaluate the same walls by modeled frontage and alley name, keeping unknowns separate."""
import csv
import json
import sys
from collections import defaultdict
from statistics import mean
from pathlib import Path

def collect(root, folder):
    kinds=defaultdict(set)
    for b in json.loads((root/'range-a/world.json').read_text())['buildings']:
        label = 'shop' if b.get('s') or b['t']==3 else 'housing' if b['t'] in (1,2) else 'other'
        kinds[str(b['id'])].add(label)
    result={}
    with (folder/'spacing.csv').open(encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):
            if r['category']!='same':continue
            labels=kinds[r['gameId']]
            kind=next(iter(labels)) if len(labels)==1 else 'unknown'
            if '巷' in r['road'] or '弄' in r['road']:kind='alley'
            key=(int(r['id']),r['direction'],r['gameId'])
            assert key not in result
            result[key]=(kind,abs(float(r['gapDiff'])),float(r['gameGap']))
    return result

a,b,c,d=map(Path,sys.argv[1:])
old,new=collect(a,b),collect(c,d)
assert old.keys()==new.keys()
groups=defaultdict(list)
changes=[]
for key,(kind,error,gap) in old.items():
    nextKind,after,now=new[key]
    groups[kind].append((error,after))
    if gap!=now or kind!=nextKind:
        changes.append(dict(key=key,kind=kind,nextKind=nextKind,gap=[gap,now],error=[error,after]))
        assert now>=min(0,gap)
summary={k:dict(count=len(v),meanAbsoluteError=[mean(t) for t in zip(*v)],
                overTwo=[sum(e>2 for e in t) for t in zip(*v)]) for k,v in groups.items()}
print(summary)
print([(r['key'][0],r['kind'],r['error']) for r in changes][:20])
Path('docs/qa/taichung-20/setbacks.json').write_text(json.dumps(dict(groups=summary,changes=changes),indent=2)+'\n')
