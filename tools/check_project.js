#!/usr/bin/env node
'use strict';
/*
 * Project contract checks.
 *
 * A rule that can be decided by reading the repository belongs in this file and not in prose.
 * Most rules here replace a sentence that used to be in README.md / RELEASE.md; the ones marked
 * "eval" come from a failure that repeated across the 18 runs of the doc ablation in .eval/.
 *
 *   node tools/check_project.js          exit 1 if any check fails
 *   node tools/check_project.js --stats  also print word / audio / size statistics
 *
 * A finding listed in KNOWN_GAPS is reported as WARN so the suite is usable as a
 * regression guard today; it turns into a failure as soon as the entry is removed.
 * Entries that no longer reproduce are reported as stale.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const P = (...a) => path.join(ROOT, ...a);
const read = (p) => fs.readFileSync(P(p), 'utf8').replace(/\r\n/g, '\n');
const exists = (p) => fs.existsSync(P(p));
const json = (p) => JSON.parse(read(p));
const walk = (dir, out = []) => {
  if (!exists(dir)) return out;
  for (const e of fs.readdirSync(P(dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) walk(rel, out); else out.push(rel);
  }
  return out;
};

// ---- limits and vocabularies -------------------------------------------------
const LIMITS = { main: 2 * 1024 * 1024, subpackage: 2 * 1024 * 1024, total: 20 * 1024 * 1024 };
const SKILL_IDS = new Set(['eliminate', 'shield', 'boost', 'bubble']);
const RUNTIME_EXT = new Set(['.js', '.json', '.wxml', '.wxss', '.png', '.mp3']);
const BRAND = json('app.json').window.navigationBarTitleText;
const OLD_NAMES = ['英语大作战'];
// wx APIs that would contradict "no server, no personal data" (the privacy guideline text).
const BANNED_WX = [
  'request', 'uploadFile', 'downloadFile', 'connectSocket', 'login', 'getUserInfo', 'getUserProfile',
  'getLocation', 'chooseImage', 'chooseMedia', 'chooseVideo', 'getClipboardData', 'setClipboardData',
  'openSetting', 'authorize', 'startBeaconDiscovery', 'getWeRunData', 'addPhoneContact', 'chooseAddress',
  'requestPayment', 'requestOrderPayment'
];
const STORAGE_WX = ['setStorageSync', 'getStorageSync', 'setStorage', 'getStorage', 'removeStorageSync', 'removeStorage', 'clearStorageSync', 'clearStorage'];
const SHARE_PAGES = ['pages/index/index', 'pages/result/result'];

// Findings that are real defects but are deliberately not failing the build yet.
// key format: `${checkId} ${findingKey}`. Delete an entry once fixed.
const KNOWN_GAPS = new Set([
  'share.hooks pages/result/result:onShareTimeline',
  'labels.single-source pages/index/index.js',
  'labels.single-source index.html',
  'preview.sync beam:spark',
  'preview.sync beam:pip',
  'ui.pet-row solo-pet-row'
]);

// ---- repository model --------------------------------------------------------
const tracked = (() => {
  try {
    // tracked + untracked-but-not-ignored: anything the uploader could pick up
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 })
      .split('\n').filter(Boolean).map((p) => p.replace(/\\/g, '/'));
  } catch {
    return walk('').filter((p) => !p.startsWith('.git/'));
  }
})();
const trackedSet = new Set(tracked);

const appJson = json('app.json');
const projectConfig = json('project.config.json');
const subRoots = appJson.subpackages.map((s) => s.root.replace(/\/$/, ''));

// packOptions.ignore with path-aware glob semantics: `*` never crosses `/`, `**` does.
function globToRegExp(pattern) {
  const segs = pattern.split('/').map((seg) => {
    let out = '';
    for (let i = 0; i < seg.length; i++) {
      if (seg[i] === '*') {
        if (seg[i + 1] === '*') { out += '.*'; i++; } else out += '[^/]*';
      } else if (seg[i] === '?') out += '[^/]';
      else out += seg[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return out;
  });
  return new RegExp(`^${segs.join('/')}$`, 'i');
}
const ignoreRules = (projectConfig.packOptions?.ignore || []).map((r) => ({
  type: r.type,
  value: r.value.replace(/\/$/, ''),
  re: r.type === 'glob' ? globToRegExp(r.value) : null
}));
function isIgnored(p) {
  return ignoreRules.some((r) =>
    r.type === 'folder' ? p === r.value || p.startsWith(`${r.value}/`)
      : r.type === 'file' ? p === r.value
        : r.re.test(p));
}
const packed = tracked.filter((p) => !isIgnored(p));
const packedSet = new Set(packed);
const inSubpackage = (p) => subRoots.find((r) => p.startsWith(`${r}/`));
const mainFiles = packed.filter((p) => !inSubpackage(p));
const bytes = (files) => files.reduce((n, p) => n + (exists(p) ? fs.statSync(P(p)).size : 0), 0);
const subpackageFiles = Object.fromEntries(subRoots.map((r) => [r, packed.filter((p) => p.startsWith(`${r}/`))]));

const sourceFiles = walk('pages').concat(walk('utils'), walk('custom-tab-bar'), ['app.js'])
  .filter((p) => p.endsWith('.js') && !p.startsWith('utils/vocab/') && p !== 'utils/audio_map.js');
const sourceText = sourceFiles.concat(walk('pages').filter((p) => p.endsWith('.wxml')), walk('custom-tab-bar').filter((p) => p.endsWith('.wxml')))
  .map((p) => read(p)).join('\n');
const wxssFiles = tracked.filter((p) => p.endsWith('.wxss'));

// ---- application model (loaded through Node, no parsing) ---------------------
const data = require('../utils/data.js');
const AUDIO_MAP = require('../utils/audio_map.js');
const words = data.allWords();
const wordSet = new Set(words.map((w) => w.en));
const picWords = data.PRIMARY_CATEGORIES.flatMap((c) => c.words);

// ---- check registry ----------------------------------------------------------
const checks = [];
const check = (id, title, fn) => checks.push({ id, title, fn });
// A finding is { key, msg } for a failure, or { key, msg, soft: true } for a warning by nature.
const f = (key, msg, soft = false) => ({ key, msg, soft });

check('vocab.shape', 'every word is [en, phonetic, zh], lowercase, unique inside its bank', () => {
  const out = [];
  const seen = new Map();
  const crossed = [];
  for (const wb of data.WORDBANKS) {
    const inBank = new Set();
    for (const w of wb.words) {
      if (!/^[a-z]+$/.test(w.en)) out.push(f(`bad-en:${w.en}`, `word "${w.en}" is not lowercase a-z`));
      if (!w.ph || w.ph === '//') out.push(f(`no-ph:${w.en}`, `"${w.en}" has no phonetic`));
      if (!w.zh) out.push(f(`no-zh:${w.en}`, `"${w.en}" has no Chinese gloss`));
      if (inBank.has(w.en)) out.push(f(`dup:${wb.id}:${w.en}`, `"${w.en}" appears twice in ${wb.id}`));
      inBank.add(w.en);
      if (seen.has(w.en)) crossed.push(`${w.en} (${seen.get(w.en)}+${wb.id})`);
      else seen.set(w.en, wb.id);
    }
  }
  // Banks are described as "deduplicated against the lower stages"; picture words break that.
  if (crossed.length) out.push(f('cross-bank', `${crossed.length} words are in more than one bank: ${crossed.join(', ')}`, true));
  return out;
});

check('vocab_all.sync', 'assets/vocab_all.json (browser preview, audio scripts) equals utils/vocab/*.js (app)', () => {
  const out = [];
  const all = json('assets/vocab_all.json');
  for (const wb of data.WORDBANKS) {
    const raw = require(`../utils/vocab/${wb.id}.js`);
    const a = JSON.stringify(raw);
    const b = JSON.stringify(all[wb.id]);
    if (a !== b) out.push(f(wb.id, `vocab_all.json["${wb.id}"] differs from utils/vocab/${wb.id}.js`));
  }
  const extra = Object.keys(all).filter((k) => !data.WORDBANKS.some((b) => b.id === k));
  if (extra.length) out.push(f(`extra:${extra.join(',')}`, `vocab_all.json has unknown banks: ${extra.join(', ')}`));
  return out;
});

check('audio.map-sync', 'assets/audio_map.json (browser preview) equals utils/audio_map.js (app)', () => {
  const js = read('utils/audio_map.js');
  const parsed = JSON.parse(js.slice(js.indexOf('=') + 1).replace(/;\s*$/, ''));
  const a = JSON.stringify(parsed, Object.keys(parsed).sort());
  const j = json('assets/audio_map.json');
  const b = JSON.stringify(j, Object.keys(j).sort());
  return a === b ? [] : [f('mismatch', 'audio_map.json and utils/audio_map.js disagree')];
});

check('audio.coverage', 'every word has a map entry and its mp3 exists; no dead map entries', () => {
  const out = [];
  const onDisk = new Set(walk('subpackages').filter((p) => p.endsWith('.mp3')));
  for (const w of words) {
    const pkg = AUDIO_MAP[w.en];
    if (!pkg) { out.push(f(`unmapped:${w.en}`, `"${w.en}" has no entry in utils/audio_map.js: it will play silently`)); continue; }
    const file = `subpackages/${pkg}/${w.en}.mp3`;
    if (onDisk.has(file)) continue;
    if (trackedSet.has(file)) out.push(f(`not-checked-out:${w.en}`, `${file} is in git but not in the working tree (reserved file name on Windows?)`, true));
    else out.push(f(`missing-file:${w.en}`, `${file} is missing`));
  }
  for (const en of Object.keys(AUDIO_MAP)) {
    if (!wordSet.has(en)) out.push(f(`stale-entry:${en}`, `audio map entry "${en}" is not a word in any bank (dead bytes in the main package)`, true));
  }
  const reachable = new Set(Object.entries(AUDIO_MAP).map(([en, pkg]) => `subpackages/${pkg}/${en}.mp3`));
  const orphans = [...onDisk].filter((p) => !reachable.has(p));
  if (orphans.length) out.push(f(`orphan-audio:${orphans.length}`, `${orphans.length} mp3 files are not reachable through the audio map: ${orphans.map((p) => p.split('/').pop()).join(', ')}`, true));
  return out;
});

check('pics.coverage', 'every picture word has subpackages/pics/<word>.png', () => {
  const out = [];
  for (const en of new Set(picWords)) {
    if (!exists(`subpackages/pics/${en}.png`)) out.push(f(`missing:${en}`, `picture for "${en}" is missing`));
    if (!data.findWord(en)) out.push(f(`not-in-bank:${en}`, `picture word "${en}" is not in any word bank`));
  }
  const orphans = walk('subpackages/pics').map((p) => p.slice('subpackages/pics/'.length, -4)).filter((en) => !picWords.includes(en));
  if (orphans.length) out.push(f(`orphan:${orphans.join(',')}`, `unused pictures: ${orphans.join(', ')}`, true));
  return out;
});

check('categories.sync', 'utils/categories.json (picture scripts) lists the same categories and words as utils/data.js', () => {
  const out = [];
  const cats = json('utils/categories.json');
  const sig = (list) => list.map((c) => `${c.id}:${c.words.join(',')}`).join('|');
  if (sig(cats) !== sig(data.PRIMARY_CATEGORIES)) out.push(f('mismatch', 'category ids / word lists differ between categories.json and data.js'));
  return out;
});

check('pets.schema', 'every pet has the full roster record, a valid skill and an existing portrait', () => {
  const out = [];
  const ids = new Set();
  const STR = ['id', 'img', 'name', 'title', 'skillId', 'skillName', 'skillDesc', 'color', 'beamColor', 'bgSoft'];
  for (const p of data.PETS) {
    for (const k of STR) if (typeof p[k] !== 'string' || !p[k]) out.push(f(`${p.id}:${k}`, `pet "${p.id}" field ${k} is missing or empty`));
    if (ids.has(p.id)) out.push(f(`${p.id}:dup`, `pet id "${p.id}" is used twice`));
    ids.add(p.id);
    if (![1, -1].includes(p.naturalFacing)) out.push(f(`${p.id}:facing`, `pet "${p.id}" naturalFacing must be 1 or -1`));
    if (!SKILL_IDS.has(p.skillId)) out.push(f(`${p.id}:skill`, `pet "${p.id}" skillId "${p.skillId}" is not one of ${[...SKILL_IDS].join(', ')}`));
    for (const k of ['color', 'beamColor', 'bgSoft']) if (p[k] && !/^#[0-9A-Fa-f]{6}$/.test(p[k])) out.push(f(`${p.id}:${k}`, `pet "${p.id}" ${k} must be #RRGGBB`));
    const img = p.img.replace(/^\//, '');
    if (p.img && !exists(img)) out.push(f(`${p.id}:img`, `pet "${p.id}" portrait ${p.img} does not exist`));
    else if (p.img && !packedSet.has(img)) out.push(f(`${p.id}:img-unpacked`, `pet "${p.id}" portrait ${p.img} is excluded from the upload by packOptions.ignore`));
  }
  return out;
});

check('pages.declared', 'app.json pages, page folders and the custom tab bar agree', () => {
  const out = [];
  for (const page of appJson.pages) {
    for (const ext of ['js', 'wxml', 'wxss', 'json']) {
      if (!exists(`${page}.${ext}`)) out.push(f(`${page}:${ext}`, `${page}.${ext} is missing`));
    }
  }
  const declared = new Set(appJson.pages);
  for (const dir of new Set(walk('pages').map((p) => p.split('/').slice(0, 2).join('/')))) {
    const page = `${dir}/${dir.split('/')[1]}`;
    if (!declared.has(page)) out.push(f(`undeclared:${page}`, `${page} is not declared in app.json`));
  }
  for (const t of appJson.tabBar?.list || []) {
    if (!declared.has(t.pagePath)) out.push(f(`tab:${t.pagePath}`, `tabBar page ${t.pagePath} is not in app.json pages`));
  }
  const custom = appJson.tabBar?.custom === true;
  for (const ext of ['js', 'wxml', 'wxss', 'json']) {
    const has = exists(`custom-tab-bar/index.${ext}`);
    if (custom && !has) out.push(f(`tabbar:${ext}`, `tabBar.custom is true but custom-tab-bar/index.${ext} is missing`));
    if (!custom && has) out.push(f(`tabbar-orphan:${ext}`, `custom-tab-bar/index.${ext} exists but tabBar.custom is not true`, true));
  }
  return out;
});

check('subpackages.declared', 'every declared subpackage exists and every subpackage folder is declared', () => {
  const out = [];
  const names = new Set();
  for (const s of appJson.subpackages) {
    const root = s.root.replace(/\/$/, '');
    if (names.has(s.name)) out.push(f(`dup-name:${s.name}`, `subpackage name "${s.name}" is declared twice`));
    names.add(s.name);
    if (!exists(root)) out.push(f(`missing:${root}`, `subpackage root ${root} does not exist`));
  }
  if (exists('subpackages')) {
    for (const d of fs.readdirSync(P('subpackages'), { withFileTypes: true }).filter((e) => e.isDirectory())) {
      if (!subRoots.includes(`subpackages/${d.name}`)) out.push(f(`undeclared:subpackages/${d.name}`, `subpackages/${d.name} is not declared in app.json`));
    }
  }
  return out;
});

check('pack.size', `main <= ${LIMITS.main >> 20}MB, each subpackage <= ${LIMITS.subpackage >> 20}MB, total <= ${LIMITS.total >> 20}MB`, () => {
  const out = [];
  const main = bytes(mainFiles);
  if (main > LIMITS.main) out.push(f('main', `main package is ${(main / 1048576).toFixed(2)}MB`));
  for (const [root, files] of Object.entries(subpackageFiles)) {
    const n = bytes(files);
    if (n > LIMITS.subpackage) out.push(f(root, `${root} is ${(n / 1048576).toFixed(2)}MB`));
  }
  const total = bytes(packed);
  if (total > LIMITS.total) out.push(f('total', `whole package is ${(total / 1048576).toFixed(2)}MB`));
  return out;
});

check('pack.contents', 'the upload contains runtime files only (docs, scripts, tests, previews are ignored)', () => {
  const out = [];
  for (const p of packed) {
    const ext = path.extname(p);
    if (!RUNTIME_EXT.has(ext)) out.push(f(p, `${p} is not a runtime file; add it to packOptions.ignore`));
  }
  return out;
});

check('pack.ignore-rules', 'every packOptions.ignore rule matches at least one file', () => {
  const out = [];
  for (const r of ignoreRules) {
    const hit = tracked.some((p) => isIgnored(p) && (r.type === 'glob' ? r.re.test(p)
      : r.type === 'folder' ? p === r.value || p.startsWith(`${r.value}/`) : p === r.value));
    if (!hit) out.push(f(`${r.type}:${r.value}`, `ignore rule ${r.type} "${r.value}" matches nothing (glob "*" does not cross "/")`, true));
  }
  return out;
});

check('pack.referenced', 'every asset path written in code exists and is uploaded', () => {
  const out = [];
  const seen = new Set();
  for (const file of sourceFiles.concat(walk('pages').filter((p) => p.endsWith('.wxml')), walk('custom-tab-bar').filter((p) => p.endsWith('.wxml')), ['app.json'])) {
    for (const m of read(file).matchAll(/["'`](\/(?:assets|subpackages)\/[^"'`$]*?)["'`]/g)) {
      const rel = m[1].slice(1);
      if (seen.has(rel)) continue;
      seen.add(rel);
      if (rel.endsWith('/')) { if (!exists(rel)) out.push(f(rel, `${file} refers to ${m[1]} which does not exist`)); continue; }
      if (!exists(rel)) out.push(f(rel, `${file} refers to ${m[1]} which does not exist`));
      else if (!packedSet.has(rel)) out.push(f(rel, `${file} refers to ${m[1]} but packOptions.ignore excludes it from the upload`));
    }
  }
  return out;
});

check('assets.orphans', 'every uploaded file under assets/ is referenced by code', () => {
  const out = [];
  for (const p of packed.filter((x) => x.startsWith('assets/'))) {
    if (!sourceText.includes(`/${p}`)) out.push(f(p, `${p} is uploaded but nothing refers to it`, true));
  }
  return out;
});

check('appid.set', 'project.config.json carries a real AppID', () => {
  const id = projectConfig.appid;
  if (!id || id === 'touristappid') return [f('appid', 'appid is empty or still "touristappid"')];
  return [];
});

check('privacy.no-network', 'no network, login, location, media or payment API in mini-program code', () => {
  const out = [];
  const re = new RegExp(`\\bwx\\.(${BANNED_WX.join('|')})\\b|\\bfetch\\(|XMLHttpRequest|new WebSocket|navigator\\.geolocation|https?://`, 'g');
  for (const file of sourceFiles) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
    for (const m of text.matchAll(re)) out.push(f(`${file}:${m[0]}`, `${file} uses ${m[0]}`));
  }
  return out;
});

check('privacy.storage', 'local storage is touched only by utils/store.js and only through its STORE_KEY', () => {
  const out = [];
  const re = new RegExp(`\\bwx\\.(${STORAGE_WX.join('|')})\\b`, 'g');
  for (const file of sourceFiles) {
    const hits = [...read(file).matchAll(re)].map((m) => m[0]);
    if (!hits.length) continue;
    if (file !== 'utils/store.js') { out.push(f(file, `${file} calls ${[...new Set(hits)].join(', ')}; storage belongs in utils/store.js`)); continue; }
    for (const m of read(file).matchAll(/\bwx\.(?:setStorageSync|getStorageSync)\(\s*([A-Za-z_$][\w$]*)/g)) {
      if (m[1] !== 'STORE_KEY') out.push(f(`store.js:${m[0]}`, `utils/store.js calls ${m[0]}... with something other than STORE_KEY`));
    }
  }
  return out;
});

check('share.hooks', 'home and result pages implement onShareAppMessage and onShareTimeline', () => {
  const out = [];
  for (const page of SHARE_PAGES) {
    const src = read(`${page}.js`);
    for (const hook of ['onShareAppMessage', 'onShareTimeline']) {
      if (!new RegExp(`\\n\\s*${hook}\\s*\\(`).test(src)) out.push(f(`${page}:${hook}`, `${page} does not implement ${hook}`));
    }
  }
  return out;
});

check('css.inset', 'no `inset` shorthand in WXSS (old WebViews do not support it)', () => {
  const out = [];
  for (const file of wxssFiles) {
    for (const m of read(file).matchAll(/(?:^|[;{\s])inset\s*:/g)) out.push(f(file, `${file} uses the inset shorthand`));
  }
  return out;
});

check('css.gradient-fallback', 'every conic-gradient is preceded by a solid-colour background in the same rule', () => {
  const out = [];
  for (const file of wxssFiles) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      let solid = false;
      let line = 1 + css.slice(0, m.index).split('\n').length - 1;
      for (const decl of m[2].split(';')) {
        const d = decl.trim();
        if (/^background(-color)?\s*:/.test(d)) {
          if (/conic-gradient\(/.test(d)) {
            if (!solid) out.push(f(`${file}:${line}`, `${file}:${line} conic-gradient without a solid fallback`));
          } else solid = true;
        }
        line += decl.split('\n').length - 1;
      }
    }
  }
  return out;
});

check('nav.safe-area', 'pages with a custom navigation bar read statusBarHeight and the menu button rect', () => {
  const out = [];
  for (const page of appJson.pages) {
    const cfg = json(`${page}.json`);
    if (cfg.navigationStyle !== 'custom') continue;
    const src = read(`${page}.js`);
    for (const token of ['statusBarHeight', 'getMenuButtonBoundingClientRect']) {
      if (!src.includes(token)) out.push(f(`${page}:${token}`, `${page} hides the navigation bar but never reads ${token}`));
    }
  }
  return out;
});

check('pk.ko', 'the PK knock-out overlay offers exactly one button: view the result', () => {
  const wxml = read('pages/pk/pk.wxml').split('\n');
  const start = wxml.findIndex((l) => l.includes('class="ko-overlay"'));
  if (start < 0) return [f('no-overlay', 'pages/pk/pk.wxml has no ko-overlay')];
  const indent = wxml[start].match(/^\s*/)[0];
  const end = wxml.findIndex((l, i) => i > start && l === `${indent}</view>`);
  const block = wxml.slice(start, end < 0 ? undefined : end + 1).join('\n');
  const taps = [...block.matchAll(/bindtap="([^"]+)"/g)].map((m) => m[1]);
  if (taps.length !== 1 || taps[0] !== 'goResultNow') return [f('buttons', `ko-overlay has ${taps.length} tap targets (${taps.join(', ')}); expected only goResultNow`)];
  return [];
});

check('labels.single-source', 'bank stage labels come from WORDBANKS[].stage; no file hard-codes a bank-id -> stage map (eval)', () => {
  const out = [];
  const ids = data.WORDBANKS.map((b) => b.id).join('|');
  const stages = [...new Set(data.WORDBANKS.map((b) => b.stage))].join('|');
  const re = new RegExp(`\\b(?:${ids})\\s*:\\s*"(?:${stages})"`, 'g');
  for (const file of sourceFiles.concat(['index.html'])) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
    const hits = [...text.matchAll(re)].map((m) => m[0]);
    if (hits.length) out.push(f(file, `${file} hard-codes a bank label map (${hits[0]}); read the stage from WORDBANKS so a new bank cannot be missed`));
  }
  return out;
});

check('preview.sync', 'the browser preview lists the same pets, with the same fields and colours, as the app', () => {
  const out = [];
  const html = read('index.html');
  const block = (html.match(/const PETS = \[([\s\S]*?)\n\s*\];/) || [, ''])[1];
  const entries = [...block.matchAll(/\{[^{}]*\}/g)].map((m) => m[0]);
  const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, (obj.match(new RegExp(`\\b${k}:\\s*"([^"]*)"`)) || [, undefined])[1]]));
  const preview = entries.map((e) => pick(e, ['id', 'name', 'skillId', 'skillName', 'img', 'beam']));
  const app = data.PETS.map((p) => ({ id: p.id, name: p.name, skillId: p.skillId, skillName: p.skillName }));
  if (JSON.stringify(preview.map((p) => ({ id: p.id, name: p.name, skillId: p.skillId, skillName: p.skillName }))) !== JSON.stringify(app)) {
    const ids = (list) => list.map((p) => p.id).join(', ');
    out.push(f('pets', `index.html pets [${ids(preview)}] differ from utils/data.js pets [${ids(app)}]`));
  }
  // The preview keeps its own copy of the roster. An entry with a different key set silently
  // loses whatever the preview does not read, so every entry must have the first entry's keys.
  const keysOf = (entry) => [...entry.matchAll(/\b([A-Za-z_]\w*)\s*:/g)].map((m) => m[1]).sort().join(',');
  const shape = entries.length ? keysOf(entries[0]) : '';
  entries.forEach((entry, i) => {
    if (keysOf(entry) !== shape) out.push(f(`shape:${preview[i].id}`, `index.html pet "${preview[i].id}" has fields [${keysOf(entry)}], the roster uses [${shape}]`));
  });
  for (const p of data.PETS) {
    const q = preview.find((x) => x.id === p.id);
    if (!q) continue;
    if (q.img !== p.img.replace(/^\//, '')) out.push(f(`img:${p.id}`, `index.html pet "${p.id}" image "${q.img}" differs from utils/data.js "${p.img}"`));
    if (q.beam !== p.beamColor) out.push(f(`beam:${p.id}`, `index.html pet "${p.id}" beam "${q.beam}" differs from utils/data.js beamColor "${p.beamColor}"`));
    const facing = (entries.find((e) => new RegExp(`\\bid:\\s*"${p.id}"`).test(e)) || '').match(/\bnaturalFacing:\s*(-?\d+)/);
    if (!facing || +facing[1] !== p.naturalFacing) out.push(f(`facing:${p.id}`, `index.html pet "${p.id}" naturalFacing ${facing ? facing[1] : 'missing'} differs from utils/data.js ${p.naturalFacing}`));
  }
  const title = (html.match(/<title>([^<]*)<\/title>/) || [, ''])[1];
  if (!title.includes(BRAND)) out.push(f('title', `index.html <title> "${title}" does not contain the app title "${BRAND}"`));
  return out;
});

check('ui.pet-row', 'a pet picker fits the whole roster: it wraps, or every pet fits one row at its minimum width (eval)', () => {
  const out = [];
  const css = read('pages/setup/setup.wxss').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (sel) => {
    const m = css.match(new RegExp(`(?:^|\\})\\s*\\${sel}\\s*\\{([^{}]*)\\}`));
    return m ? m[1] : '';
  };
  const rpx = (decl) => { const m = (decl || '').match(/(-?\d+(?:\.\d+)?)rpx/); return m ? +m[1] : 0; };
  // padding shorthand: 1 value = all sides, 2 = vertical horizontal, 4 = top right bottom left
  const padX = (decl) => {
    const v = (decl.match(/padding\s*:\s*([^;]+)/) || [, ''])[1].trim().split(/\s+/).filter(Boolean);
    if (v.length === 1) return rpx(v[0]);
    if (v.length === 2 || v.length === 3) return rpx(v[1]);
    return v.length === 4 ? rpx(v[1]) + rpx(v[3]) : 0;
  };
  const lines = read('pages/setup/setup.wxml').split('\n');
  lines.forEach((line, i) => {
    if (!/wx:for="\{\{pets\}\}"/.test(line)) return;
    // the element's attributes are spread over several lines: class follows wx:for, the row precedes it
    const after = lines.slice(i, i + 4).join('\n');
    const before = lines.slice(Math.max(0, i - 4), i).join('\n');
    const itemClass = ((after.match(/class="([^"{]+)/) || [, ''])[1]).trim().split(/\s+/)[0];
    const rowClass = ((before.match(/class="([^"]+)"/g) || []).pop() || '').replace(/^class="|"$/g, '').trim();
    if (!itemClass || !rowClass) { out.push(f(`unparsed:${i + 1}`, `pages/setup/setup.wxml:${i + 1} pet loop has no static row or item class`)); return; }
    const row = rule(`.${rowClass}`);
    if (/flex-wrap\s*:\s*wrap/.test(row) || /display\s*:\s*grid/.test(row)) return;
    // fixed-width images inside the item set its minimum width; text alone can wrap to one glyph
    const inner = lines.slice(i + 1, i + 8).join('\n');
    const images = [...inner.matchAll(/class="([^"{]+)/g)].map((m) => m[1].trim().split(/\s+/)[0]).filter((c) => /img/.test(c));
    const fixed = images.map((c) => rpx(rule(`.${c}`).match(/width\s*:\s*[^;]+/)?.[0]));
    const min = Math.max(0, ...fixed) + 2 * padX(rule(`.${itemClass}`)) + 2 * rpx(rule(`.${itemClass}`).match(/border(?:-width)?\s*:\s*[^;]+/)?.[0]);
    const gap = rpx(row.match(/gap\s*:\s*[^;]+/)?.[0]);
    const need = data.PETS.length * min + (data.PETS.length - 1) * gap;
    if (need > 750) out.push(f(rowClass, `.${rowClass} does not wrap: ${data.PETS.length} pets need ${need}rpx at minimum width, a row is at most 750rpx wide`));
  });
  return out;
});

check('tests.wx-stub', 'the test runtime stub implements every wx API the app calls (eval)', () => {
  const out = [];
  const { createRuntime } = require('../tests/helpers/mini.js');
  const stub = createRuntime().wx;
  for (const file of sourceFiles) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
    for (const m of text.matchAll(/\bwx\.([A-Za-z_]\w*)\s*\(/g)) {
      if (typeof stub[m[1]] !== 'function') out.push(f(`${file}:${m[1]}`, `${file} calls wx.${m[1]}, which tests/helpers/mini.js does not stub: tests of that page would crash in the harness only`));
    }
  }
  return out;
});

check('brand.name', 'no source file still carries a former product name', () => {
  const out = [];
  // .filter(exists): a file deleted in the working tree is still listed by git until the deletion is staged
  for (const p of tracked.filter((x) => /\.(js|py|json|html|wxml|md)$/.test(x) && !x.startsWith('utils/vocab/') && !x.startsWith('tools/') && !x.startsWith('tests/') && x !== 'utils/audio_map.js').filter(exists)) {
    for (const old of OLD_NAMES) if (read(p).includes(old)) out.push(f(`${p}:${old}`, `${p} mentions the former name "${old}"`));
  }
  return out;
});

check('comments.no-derived-counts', 'comments and docstrings do not restate word counts (they go stale; run --stats instead)', () => {
  const out = [];
  const re = /\b\d{1,3},\d{3}\b|\b\d{4,}\s*(?:词|条)\b/;
  const files = tracked.filter((p) => /\.(js|py)$/.test(p) && !p.startsWith('utils/vocab/') && p !== 'utils/audio_map.js' && !p.startsWith('tools/') && !p.startsWith('tests/'));
  for (const p of files) {
    for (const line of read(p).split('\n')) {
      if (!/(^|\s)(\/\/|#|\*|""")/.test(line)) continue;
      const m = line.match(re);
      if (m) out.push(f(`${p}:${m[0]}`, `${p} comment restates a derived count: "${m[0].trim()}"`));
    }
  }
  return out;
});

check('store.dead-fields', 'every field in the store DEFAULTS is used somewhere', () => {
  const out = [];
  const src = read('utils/store.js');
  const block = (src.match(/const DEFAULTS = \{([\s\S]*?)\n\};/) || [, ''])[1].replace(/\/\/.*$/gm, '');
  const keys = [...block.matchAll(/^\s*([A-Za-z_]\w*):/gm)].map((m) => m[1]);
  const rest = sourceFiles.filter((p) => p !== 'utils/store.js').map((p) => read(p)).join('\n');
  for (const k of keys) {
    const used = new RegExp(`\\b${k}\\b`).test(src.replace(/const DEFAULTS = \{[\s\S]*?\n\};/, '')) || new RegExp(`\\b${k}\\b`).test(rest);
    if (!used) out.push(f(k, `store field "${k}" is never read or written outside DEFAULTS`, true));
  }
  return out;
});

// ---- runner ------------------------------------------------------------------
function run() {
  const showStats = process.argv.includes('--stats');
  const reproduced = new Set();
  let failed = 0;
  let warned = 0;
  for (const { id, title, fn } of checks) {
    let findings;
    try { findings = fn(); } catch (e) { findings = [f('crashed', `${e.message}`)]; }
    const lines = [];
    for (const x of findings) {
      const gapKey = `${id} ${x.key}`;
      const known = KNOWN_GAPS.has(gapKey);
      if (known) reproduced.add(gapKey);
      if (x.soft || known) { warned++; lines.push(`    WARN  ${x.msg}${known ? '  [known gap]' : ''}`); }
      else { failed++; lines.push(`    FAIL  ${x.msg}  [${x.key}]`); }
    }
    const hard = findings.some((x) => !x.soft && !KNOWN_GAPS.has(`${id} ${x.key}`));
    console.log(`${hard ? 'FAIL' : lines.length ? 'warn' : ' ok '}  ${id}  ${title}`);
    for (const l of lines) console.log(l);
  }
  for (const k of KNOWN_GAPS) {
    if (!reproduced.has(k)) { warned++; console.log(`    WARN  known gap no longer reproduces, delete it from KNOWN_GAPS: ${k}`); }
  }
  const mb = (n) => `${(n / 1048576).toFixed(2)}MB`;
  console.log('');
  console.log(`main ${mb(bytes(mainFiles))} | ${subRoots.length} subpackages ${mb(bytes(packed.filter(inSubpackage)))} | total ${mb(bytes(packed))}`);
  if (showStats) {
    console.log('');
    for (const wb of data.WORDBANKS) console.log(`${wb.id.padEnd(8)} ${String(wb.words.length).padStart(5)} words`);
    console.log(`${'total'.padEnd(8)} ${String(words.length).padStart(5)} words, ${Object.keys(AUDIO_MAP).length} audio entries, ${picWords.length} picture words, ${data.PETS.length} pets`);
  }
  console.log(`${checks.length} checks, ${failed} failed, ${warned} warnings`);
  process.exit(failed ? 1 : 0);
}

run();
