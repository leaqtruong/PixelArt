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
const requiredPages = [
  'index.html', 'features.html', 'tools.html', 'showcase.html', 'pricing.html', 'faq.html', 'desktop.html',
  'studio.html', 'character.html', 'background.html', 'rotations.html', 'civitai.html', 'animate.html',
  'tileset.html', 'edit.html', 'convert.html', 'utility.html', 'account.html', 'sync.html', 'admin.html',
];
const missingPages = requiredPages.filter((name) => !htmlFiles.includes(name));
check('html pages present', missingPages.length === 0 && htmlFiles.length === requiredPages.length, `count=${htmlFiles.length}${missingPages.length ? ' missing=' + missingPages.join(',') : ''}`);

let missingRefs = 0;
let shellGaps = 0;
const bannedCopy = [];
for (const file of htmlFiles) {
  const html = fs.readFileSync(path.join(frontendDir, file), 'utf8');
  if (!html.includes('<nav class="topnav"') || !html.includes('class="lp-footer"')) {
    shellGaps += 1;
    failures.push(`${file} missing shared nav/footer`);
  }
  const visible = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
  if (visible.includes('—') || visible.includes('–')) bannedCopy.push(`${file}: em/en dash`);
  for (const word of ['local', 'locally', 'demo', 'offline', 'unavailable', 'real', 'output']) {
    const pattern = new RegExp(`\\b${word}\\b`, 'i');
    if (pattern.test(visible)) bannedCopy.push(`${file}: ${word}`);
  }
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
check('shared header and footer on every page', shellGaps === 0, `gaps=${shellGaps}`);
check('local asset and page references', missingRefs === 0, `missing=${missingRefs}`);
check('site copy rules', bannedCopy.length === 0, bannedCopy.slice(0, 8).join('; '));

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
