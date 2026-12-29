import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');
const frontendDir = path.join(webDir, 'frontend');
const serverDir = path.join(webDir, 'server');

const failures = [];
function check(label, ok, detail = '') {
  if (!ok) failures.push(`${label}${detail ? ': ' + detail : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ' :: ' + detail : ''}`);
}

for (const required of ['web/server/index.js', 'web/frontend/index.html', 'database/schema.sql', 'package.json']) {
  check(`required ${required}`, fs.existsSync(path.join(rootDir, required)));
}

const htmlFiles = fs.readdirSync(frontendDir).filter((name) => name.endsWith('.html'));
check('html pages present', htmlFiles.length === 14, `count=${htmlFiles.length}`);

let missingRefs = 0;
for (const file of htmlFiles) {
  const html = fs.readFileSync(path.join(frontendDir, file), 'utf8');
  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = match[1];
    if (/^(https?:|#|data:|mailto:)/i.test(url)) continue;
    const clean = url.split('?')[0].split('#')[0];
    if (!clean) continue;
    const target = clean.startsWith('/') ? path.join(frontendDir, clean.slice(1)) : path.join(frontendDir, clean);
    if (!fs.existsSync(target)) {
      missingRefs += 1;
      failures.push(`${file} -> ${url}`);
    }
  }
}
check('local asset and page references', missingRefs === 0, `missing=${missingRefs}`);

function walk(dir, ext) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

const serverModules = walk(serverDir, '.js');
let syntaxFailures = 0;
for (const file of serverModules) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    syntaxFailures += 1;
    failures.push(`${path.relative(rootDir, file)}: ${(result.stderr || '').trim().split('\n')[0]}`);
  }
}
check('server module syntax', syntaxFailures === 0, `modules=${serverModules.length}`);

const schema = fs.readFileSync(path.join(rootDir, 'database', 'schema.sql'), 'utf8');
const hasGallery = /CREATE TABLE IF NOT EXISTS studio\.gallery_items/.test(schema);
const hasTools = /CREATE TABLE IF NOT EXISTS studio\.tools/.test(schema);
check('schema has DB-backed tools and gallery tables', hasGallery && hasTools);

console.log(failures.length ? `\nWEB_BUILD_FAILED (${failures.length})` : '\nWEB_BUILD_OK');
process.exitCode = failures.length ? 1 : 0;
