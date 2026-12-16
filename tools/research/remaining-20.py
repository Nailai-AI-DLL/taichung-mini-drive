"""Only close baseline flags confirmed by the paired build."""
import csv
import json
from pathlib import Path
out=Path('docs/qa/taichung-20')
with (out.parent/'taichung-19/remaining.csv').open() as f:
    rows=list(csv.DictReader(f))
report=json.loads((out/'comparison.json').read_text())
reasons={r['id']:r['reason'] for r in json.loads((out/'batch.json').read_text())}
assert set(report['fixed'])=={k for k,v in reasons.items() if v=='preview'}
assert not report['newErrors'] and not report['largerWidthErrors']
assert set(report['fixed'])=={r['id'] for r in report['changed']}
remaining=[dict(r,review20=reasons.get(int(r['id']),r['queue'])) for r in rows if int(r['id']) not in report['fixed']]
assert len(remaining)==report['after']['above2']
with (out/'remaining.csv').open('w',newline='') as f:
    w=csv.DictWriter(f,fieldnames=remaining[0].keys(),lineterminator='\n')
    w.writeheader()
    w.writerows(remaining)
