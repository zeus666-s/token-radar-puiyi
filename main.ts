// Token Radar runner: snapshot in, board + dashboard data + screenshots + dossier out.
// Runs on Node 22 with the standard library only; MAKEFUN_OUTPUT_DIR stands in for /output locally.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX = 65_536;
const IMAGE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function flag(name, fallback) {
  const direct = process.argv.indexOf(`--${name}`);
  if (direct >= 0 && direct + 1 < process.argv.length) return process.argv[direct + 1];
  const equal = process.argv.find((a) => a.startsWith(`--${name}=`));
  return equal === undefined ? fallback : equal.slice(name.length + 3);
}

const inputArg = flag('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`radar: gate issue: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'board.js'), `window.BOARD=${JSON.stringify({ rows: board })};\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyDir(from, to) {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(to, name));
    names.push(name);
  }
  return names;
}

const pageFiles = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (!pageFiles.includes('index.html')) {
  process.stderr.write('radar: dashboard/index.html is missing\n');
  process.exit(1);
}
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`radar: ${shots.length} screenshots; three or four are required\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE.test(name)) {
    process.stderr.write(`radar: bad screenshot name ${name}\n`);
    process.exit(1);
  }
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: TEXT_MAX,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
}));

process.stdout.write(
  `radar: ${snapshot.protocols.length} protocols, ${board.length} ranked rows, ${radar.early_size} early finds\n` +
  `radar: wrote board.json, data.js, dashboard (${pageFiles.length} files), screenshots (${shots.length}) and dossier.json\n`,
);
