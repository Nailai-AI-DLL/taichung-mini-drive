"""Check calibrated edges, same-wall setbacks and deployed arcade paths against 18E."""
import json
import sys
from pathlib import Path
from statistics import mean

old, new = map(Path, sys.argv[1:3])
out = Path('docs/qa/taichung-19')
def read(p):
    return json.loads(p.read_text())

def routes(p):
    return sorted(json.dumps(r, sort_keys=True) for r in read(p))

report = read(new/'entry-regression.json')
assert report == read(old/'entry-regression.json'), 'Inspect changes to entrance identities and pass rates'
assert routes(new/'routes.json') == routes(Path('src/world/gen/arcade-routes.json'))
assert report['comparable']['lost'] == 0
edges = []
for row in read(out/'comparison.json')['changed']:
    for side, (a,b) in row['sides'].items():
        assert a['category'] == b['category']
        if b['category'] != 'same':
            continue
        assert a['gameId'] == b['gameId']
        assert float(b['asphaltGap']) >= float(b['gameGap']) >= 0
        edges.append(dict(id=row['id'],side=side,building=b['gameId'],
                          gapErrors=[abs(float(x['gapDiff'])) for x in (a,b)],
                          edgeToWall=float(b['gameGap']),asphaltToWall=float(b['asphaltGap'])))
assert len(edges) == 8
assert all(e["gapErrors"][1] <= e["gapErrors"][0] for e in edges)
means = [mean(e['gapErrors'][i] for e in edges) for i in range(2)]
assert means[1] < means[0]
data = dict(meanAbsoluteGap=means,edges=edges,entrances=report)
(out/'frontage.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
print('Matched sides:',len(edges),'mean setback error:',means)
