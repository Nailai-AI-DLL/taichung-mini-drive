// Verify the same pinned build for PR and Pages, before artifact upload.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const lock = readFileSync('map-data.lock','utf8');
const revision = /^id=(\d{8}-\d{6}-[a-f0-9]{7,40})$/m.exec(lock)?.[1];
const sha = /^commit=([a-f0-9]{40})$/m.exec(lock)?.[1];
assert.ok(revision && sha?.startsWith(revision.split('-')[2]), 'Invalid map version lock');
const opts = {stdio:'inherit', env:{...process.env,VITE_BASE:'/taichung-mini-drive/',VITE_MAP_REVISION:revision}};
execFileSync('npm',['run','build'],opts);
assert.ok(readFileSync('dist/index.html','utf8').includes('/taichung-mini-drive/assets/'));
execFileSync(process.execPath,['tests/e2e/map-baseline.mjs'],opts);
