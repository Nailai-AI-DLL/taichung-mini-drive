#!/bin/bash
# Run separately with the 18E and candidate map and matching building-changes log.
set -eu
d=${1:?output directory}
mkdir -p "$d"
SECTION_PROFILES="$d/profiles.jsonl" node --import tsx tools/research/road-sections.mjs "$d/current.csv" public/map docs/qa/taichung-18/baseline/current.csv
node --import tsx tools/research/wide-sources.mjs "$d/current.csv" "$d/profiles.jsonl" "$d"
node --max-old-space-size=4800 --import tsx tools/research/building-retention.mjs "$d/buildings.json" "$d/profiles.jsonl" "$d/rays.jsonl"
node tools/research/street-space.mjs "$d/rays.jsonl" "$d"
if [ -n "${2:-}" ]; then
  python3 tools/research/compare-streets-18.py "$2" "$d" "$d/comparison.json"
fi
