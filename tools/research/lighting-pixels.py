"""Read-only pixel audit. python3 lighting-pixels.py <before-after-folder> <output-folder>"""
import csv
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import PIL
from PIL import Image


# Anchors were identified visually in the day images and checked against night lane centers.
# Endpoints inclusive. Each row takes the rounded center ± n horizontal pixels.
# The road control is the union of two equally wide bands at ± d pixels.
avenue = [
    ('solid-white', 766, 575, 827, 695, 5, 38),
    ('dashed-white', 526, 477, 490, 515, 2, 22),
]
taiyuan = [
    ('dashed-white', 1085, 650, 1133, 710, 5, 38),
    ('double-yellow-L', 777, 425, 753, 484, 0, 21),
    ('double-yellow-R', 783, 425, 762, 484, 0, 21),
    ('white-by-lamp', 354, 620, 230, 700, 5, 35),
]
bands = {'avenue-drive': avenue, 'avenue-night': avenue, 'taiyuan': taiyuan, 'taiyuan-night': taiyuan}
root, out = map(Path, sys.argv[1:])
out.mkdir(exist_ok=True, parents=True)
versions = ['before', 'after']
coeff = np.array([0.2126, 0.7152, 0.0722])
tone = np.arange(256) / 255
linear = np.where(tone <= 0.04045, tone / 12.92, ((tone + 0.055) / 1.055) ** 2.4)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_capture(version):
    meta = json.loads((root / version / 'capture.json').read_text())
    assert not meta['errors'], meta['errors']
    by_name = {v['name']: v for v in meta['results']}
    assert len(by_name) == len(meta['results']) == 12
    return by_name


def rnd(number):
    return round(float(number), 3)


def overview(y):
    quantiles = np.percentile(y, [5, 50, 95, 99])
    return dict(mean=rnd(y.mean()), **dict(zip(['p05','p50','p95','p99'], map(rnd,quantiles))),
                darkPct=rnd(100 * (y < 15).mean()), brightPct=rnd(100 * (y > 245).mean()))


def band_measure(rgb, y, a, b, c, d, half_width, spacing):
    rows = np.arange(b, d+1)[:, None]
    x = np.rint(np.linspace(a, c, rows.size)).astype(int)[:, None] + np.arange(-half_width, half_width+1)
    bg = np.hstack((x-spacing, x+spacing))
    assert bg.min() >= 0 and bg.max() < y.shape[1]
    mark_value = np.median(y[rows,x])
    road_value = np.median(y[rows,bg])
    mark_lin = np.median(linear[rgb[rows,x]] @ coeff)
    road_lin = np.median(linear[rgb[rows,bg]] @ coeff)
    return dict(mark=rnd(mark_value), road=rnd(road_value), delta=rnd(mark_value-road_value),
                ratio=rnd((mark_lin+0.05)/(road_lin+0.05)))


def pair(name, label, results):
    row = {'view':name, 'feature':label}
    for k in results[0]:
        row[k+'Before'] = results[0][k]
        row[k+'After'] = results[1][k]
        row[k+'Change'] = rnd(results[1][k]-results[0][k])
    return row


old, new = map(read_capture, versions)
assert old.keys() == new.keys()
totals, samples, files = [], [], {}
for name, view in old.items():
    assert (view['view'], view['night']) == (new[name]['view'], new[name]['night']), name
    results = []
    local = []
    for v in versions:
        p = root / v / (name+'.jpg')
        files[str(p.relative_to(root))] = sha(p)
        with Image.open(p) as image:
            assert image.size == (1280,720) and image.mode == 'RGB'
            rgb = np.asarray(image)
        y = rgb @ coeff
        results.append(overview(y))
        local.append([band_measure(rgb, y, *spec[1:]) for spec in bands.get(name, [])])
    totals.append(pair(name,'night' if view['night'] else 'day',results))
    for spec, measurement in zip(bands.get(name,[]), zip(*local)):
        label, a,b,c,d,r,spacing = spec
        samples.append(dict(**pair(name,label,measurement),x0=a,y0=b,x1=c,y1=d,
                            radius=r,flank=spacing,markPixels=(d-b+1)*(2*r+1)))

for stem, rows in [('views',totals),('lanes',samples)]:
    with (out/(stem+'.csv')).open('w',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=rows[0].keys(),lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)

report = {
    'method': {
      'inputs':'12 paired 1280x720 RGB JPEGs. Same name, world-space view and day/night flag. Whole image includes sky, signs and lit windows.',
      'brightness':'Y-prime = 0.2126R + 0.7152G + 0.0722B on 8 bit sRGB. Dark fraction <15, bright fraction >245, both percentages.',
      'sampling':'For each y inclusive use nearest-even rounded linear x interpolation ± radius, compared to identical road bands ± flank px. Static offsets selected on existing lane lines. One-pixel center stripes on double yellow are sensitive to antialiasing and JPEG.',
      'contrast':'Mark and road are median Y-prime. Delta = mark minus road. Ratio = (median linear luminance of mark + .05)/(median linear luminance of road + .05) after inverse sRGB; descriptive, not a compliance score.',
      'scope':'The road samples cover two matched views by day and night. No claim of all-map coverage or isolation of changes to individual shaders.',
      'pillow':PIL.__version__, 'numpy':np.__version__,
    },
    'captures':{v:sha(root/v/'capture.json') for v in versions}, 'sha256':files,
    'views':totals, 'lanes':samples,
}
(out/'lighting-pixels.json').write_text(json.dumps(report, indent=2)+'\n')
for row in totals:
    print(row['view'],row['meanBefore'],row['meanAfter'],row['darkPctBefore'],row['darkPctAfter'],row['brightPctBefore'],row['brightPctAfter'])
for row in samples:
    print(row['view'],row['feature'],*(row[k+v] for k in ['mark','road','delta','ratio'] for v in ['Before','After']))
