"""從 road-sections.mjs 的兩種道路面量同一批 R0002 斷面。"""
import csv
import json
import math
import os
from pathlib import Path
from statistics import median
import struct
import sys

gov, temp, output = map(Path, sys.argv[1:4])
meta = json.loads(sys.argv[4])
x0, z0, x1, z1 = meta['bounds']
scale = meta['scale']
origin = meta['origin']
width = scale*(x1-x0)
mask = (temp/'mask.bin').read_bytes()
assert len(mask) == width*scale*(z1-z0)
profiles = os.getenv('SECTION_PROFILES')


def pick(x, z):
    return mask[int(scale*(z-z0))*width + int(scale*(x-x0))]


def intervals(bits, flag, max_gap=0):
    runs = []
    for i, value in enumerate(bits, -240):
        if not value & flag:
            continue
        if not runs or i-runs[-1][1] > max_gap*4+1:
            runs.append([i, i, 1])
        else:
            runs[-1][1] = i
            runs[-1][2] += 1
    return runs


def span(bits, flag, max_gap):
    """沿法線每 25 cm 取樣，合併容許的小缺口，選擇最靠近中心線的一組。"""
    runs = intervals(bits, flag, max_gap)
    if not runs:
        return None
    a, b, count = min(runs, key=lambda t: max(t[0],-t[1]))
    if a == -240 or b == 239 or max(a,-b) > max(8,2*max_gap):
        return None
    return (b-a+1)/4, (b+a+1)/8, count/4


def measure(points, nominal, detail):
    lengths = [0]
    for a, b in zip(points, points[1:]):
        lengths.append(lengths[-1]+math.dist(a,b))

    def point(s):
        for i in range(1, len(lengths)):
            if lengths[i] >= s and lengths[i] > lengths[i-1]:
                a, b = points[i-1], points[i]
                t = (s-lengths[i-1])/(lengths[i]-lengths[i-1])
                return a[0]*(1-t)+b[0]*t, a[1]*(1-t)+b[1]*t
        raise ValueError('取樣位置超出路段')

    mid = lengths[-1]*0.5
    if mid < max(20, nominal*0.75):
        return
    x, z = point(mid)
    if not (x0+70 < x < x1-70 and z0+70 < z < z1-70):
        return
    a, b = point(mid-9), point(mid+9)
    length = math.dist(a,b)
    if length < 17.95:
        return
    dx, dz = (b[0]-a[0])/length, (b[1]-a[1])/length
    if profiles:
        detail.update(nominal=nominal, dx=dx, dz=dz, samples=[])
    samples = []
    gap = min(10, max(1, nominal*0.2))
    for ds in [-6, 0, 6]:
        px, pz = point(mid+ds)
        bits = [pick(px+dz*(j/4+0.125), pz-dx*(j/4+0.125)) for j in range(-240,240)]
        ref, street = span(bits,1,gap), span(bits,6,gap)
        if profiles:
            def ranges(flag):
                return [[a/4, (b+1)/4] for a,b,_ in intervals(bits, flag)]
            station = dict(ds=ds, x=px, z=pz, ref=ref, street=street,
                           surface=ranges(1), asphalt=ranges(2), other=ranges(4))
            if nominal >= 40:
                station['sensitivity'] = {str(g): span(bits,6,g) for g in (1, 3, 5)}
            detail['samples'].append(station)
        if not ref or not street:
            if profiles:
                continue
            return
        asphalt = sum(1 for j,h in enumerate(bits,-240)
                      if h & 2 and abs(j/4+0.125-street[1]) < street[0]/2)/4
        samples.append(ref+street+(asphalt,))
    if len(samples) < 3:
        detail['status'] = 'incomplete'
        return
    if any(max(a[j] for a in samples)-min(a[j] for a in samples) > 1.5 for j in (0,3)):
        detail['status'] = 'unstable'
        return
    ref, offset, filled, actual, centre, paved, asphalt = map(median, zip(*samples))
    consistent = max(abs(ref-nominal), abs(offset)) <= max(1,nominal*0.1)
    detail['status'] = 'ok' if consistent else 'inconsistent'
    return [round(x,2), round(z,2), round(math.degrees(math.atan2(dx,-dz))%360,1),
            nominal,ref,actual,actual-ref,centre-offset,filled,paved,asphalt,int(consistent)]


stem = gov/'shp/centerline/114期末_R0002_1226'
rows = []
if profiles:
    assert Path(profiles).resolve() != output.resolve()
    profile_file = Path(profiles).open('w', encoding='utf-8')
with stem.with_suffix('.shp').open('rb') as shp, stem.with_suffix('.dbf').open('rb') as db, \
        (gov/'centerline-114.csv').open(encoding='utf-8-sig', newline='') as src:
    shp.seek(100)
    _, header, record = struct.unpack_from('<IHH', db.read(32),4)
    db.seek(header)
    records = csv.reader(src)
    next(records)
    for r in records:
        _, n = struct.unpack('>ii', shp.read(8))
        d = shp.read(n*2)
        assert int(r[0]) == int(db.read(record)[1:9])
        if r[14] != '平面路段' or not r[7] or float(r[7]) <= 0:
            continue
        parts, count = struct.unpack_from('<ii',d,36)
        if parts != 1:
            continue
        x, y = struct.unpack_from('<2d',d,48)
        if abs(x-float(r[10])) > .02 or abs(y-float(r[11])) > .02:
            continue
        pts = [(x-origin['e'], origin['n']-y) for x,y in struct.iter_unpack('<dd',d[48:48+16*count])]
        detail = {}
        result = measure(pts,float(r[7]),detail)
        if profiles and 'samples' in detail:
            detail.update(id=int(r[0]), road=r[2]+r[4]+r[5], district=r[3])
            print(json.dumps(detail, ensure_ascii=False, separators=(',', ':')), file=profile_file)
        if result:
            rows.append([int(r[0]),r[2]+r[4]+r[5],r[3],*result])
    assert not shp.read(1)
if profiles:
    profile_file.close()
with output.open('w', encoding='utf-8-sig', newline='') as f:
    writer = csv.writer(f)
    writer.writerow('r0002_id road district x z heading ref_width gov_span street_span delta centre_delta gov_fill street_fill asphalt_fill consistent'.split())
    writer.writerows(rows)
usable = [r for r in rows if r[-1]]
large = [r for r in usable if r[6] >= 40]
print(output, '穩定斷面', len(rows), '參考一致', len(usable), '寬路', len(large),
      '寬路誤差超過兩公尺', sum(abs(r[9]) > 2 for r in large))


def report(values):
    errors = sorted(abs(float(r[9])) for r in values)
    return dict(median=median(errors), p90=errors[round((len(errors)-1)*0.9)],
                above_2m=sum(x > 2 for x in errors),
                median_centre_shift=median(abs(float(r[10])) for r in values))


if 'baseline' in meta:
    with open(meta['baseline'], encoding='utf-8-sig', newline='') as f:
        before = csv.reader(f)
        assert next(before)[0] == 'r0002_id'
        old = {int(r[0]): r for r in before if r[-1] == '1'}
    new = {r[0]: r for r in usable}
    fixed = old.keys() & new.keys()
    print('退出', sorted(old.keys()-new.keys()), '新增', sorted(new.keys()-old.keys()))
    for minimum in (0,40):
        keys = [k for k in fixed if float(old[k][6]) >= minimum]
        if not keys:
            continue
        if any(old[k][1:3] != new[k][1:3] or list(map(float,old[k][3:8])) != new[k][3:8] for k in keys):
            raise ValueError('兩份 CSV 的市府斷面有異，請以同一批參考資料量測')
        print('名義路寬 ≥', minimum, 'm，配對', len(keys))
        print('  前', report([old[k] for k in keys]))
        print('  後', report([new[k] for k in keys]))
