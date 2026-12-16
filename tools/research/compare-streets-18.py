"""Compare the same municipal transects and street-facing walls in two map builds."""
import csv
import json
import sys
from pathlib import Path
from statistics import median


def read(folder, name, keys):
    with (folder / name).open(encoding='utf-8-sig', newline='') as f:
        result = {}
        for row in csv.DictReader(f):
            if row.get('consistent', '1') != '1':
                continue
            key = tuple(row[k] for k in keys)
            assert key not in result, key
            result[key] = row
        return result


def compare(before, after):
    roads = [read(d, 'current.csv', ['r0002_id']) for d in (before, after)]
    walls = [read(d, 'spacing.csv', ['id', 'direction']) for d in (before, after)]
    assert roads[0].keys() == roads[1].keys() and len(roads[0]) == 11911
    assert walls[0].keys() == walls[1].keys() and len(walls[0]) == 23822
    summary = dict(paired=len(roads[0]), sides=len(walls[0]), changed=[], fixed=[], newErrors=[])
    for (key,), a in roads[0].items():
        b = roads[1][key,]
        assert all(a[k] == b[k] for k in ('x','z','heading','road','gov_span','ref_width','gov_fill')), key
        delta = [float(r['delta']) for r in (a,b)]
        axis = [float(r['centre_delta']) for r in (a,b)]
        if abs(delta[0]) > 2 >= abs(delta[1]):
            summary['fixed'].append(int(key))
        if abs(delta[1]) > 2 >= abs(delta[0]):
            summary['newErrors'].append(int(key))
        sides = {}
        for side in ('left','right'):
            pair = [w[key,side] for w in walls]
            assert pair[0]['refId'] == pair[1]['refId'] and pair[0]['refFace'] == pair[1]['refFace']
            if pair[0] != pair[1]:
                sides[side] = [{k: r[k] for k in ('category','gameId','refEdge','gameEdge','refGap','gameGap','gapDiff','faceDiff','asphaltGap')} for r in pair]
        if a != b or sides:
            summary['changed'].append(dict(id=int(key), road=a['road'], widthError=delta, axisError=axis, sides=sides))
    for label, table in zip(('before','after'), roads):
        errors = [abs(float(r['delta'])) for r in table.values()]
        summary[label] = dict(above2=sum(e>2 for e in errors), median=median(errors),
                              mean=sum(errors)/len(errors))
    for label, table in zip(('before','after'), walls):
        same = [r for r in table.values() if r['category']=='same']
        summary[label].update(same=len(same), gapOver2=sum(abs(float(r['gapDiff']))>2 for r in same),
                              gapMean=sum(abs(float(r['gapDiff'])) for r in same)/len(same))
    same = [{k for k,r in table.items() if r['category']=='same'} for table in walls]
    fixed = sorted(same[0] & same[1])
    def mean_gap(table):
        return sum(abs(float(table[k]['gapDiff'])) for k in fixed)/len(fixed)
    summary['wallPairs'] = dict(count=len(fixed), lost=sorted(same[0]-same[1]),
                                added=sorted(same[1]-same[0]), means=list(map(mean_gap,walls)))
    summary['largerWidthErrors'] = [r['id'] for r in summary['changed']
                                    if abs(r['widthError'][1]) > abs(r['widthError'][0])]
    return summary


if __name__ == '__main__':
    result = compare(Path(sys.argv[1]), Path(sys.argv[2]))
    Path(sys.argv[3]).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print({k:v for k,v in result.items() if k!='changed'})
    for row in result['changed']:
        print(row['id'],row['road'],row['widthError'],row['axisError'])
    assert not result['newErrors']
    assert not result['largerWidthErrors']
    assert not result['wallPairs']['lost']
    assert not result['wallPairs']['added']
    assert result['after']['gapOver2'] <= result['before']['gapOver2']
    assert result['wallPairs']['means'][1] <= result['wallPairs']['means'][0]
