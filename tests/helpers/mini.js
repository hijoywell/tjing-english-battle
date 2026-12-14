'use strict';
/*
 * Minimal stand-in for the WeChat mini-program runtime, so that utils and page
 * controllers can run under `node --test` without the WeChat devtools.
 */
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

// Require a project module with an empty module cache, so each test starts clean.
function freshRequire(rel) {
  for (const k of Object.keys(require.cache)) {
    if (k.startsWith(`${ROOT}${path.sep}`)) delete require.cache[k];
  }
  return require(path.join(ROOT, rel));
}

const DECLARED_SUBPACKAGES = new Set(require('../../app.json').subpackages.map((s) => s.name));

function createRuntime(opts = {}) {
  const storage = Object.assign({}, opts.storage);
  const log = { toast: [], navigateTo: [], redirectTo: [], switchTab: [], navigateBack: [], vibrate: [], loadSubpackage: [], title: [], played: [] };
  const contexts = [];
  const wx = {
    getStorageSync: (k) => (k in storage ? JSON.parse(JSON.stringify(storage[k])) : ''),
    setStorageSync: (k, v) => { storage[k] = JSON.parse(JSON.stringify(v)); },
    createInnerAudioContext: () => {
      const a = {
        src: '', stopped: 0,
        onError() {},
        stop() { this.stopped += 1; },
        play() { log.played.push(this.src); }
      };
      contexts.push(a);
      return a;
    },
    loadSubpackage: ({ name, success, fail }) => {
      log.loadSubpackage.push(name);
      if (opts.loadSubpackageFails || !DECLARED_SUBPACKAGES.has(name)) fail(); else success();
    },
    vibrateShort: (o) => log.vibrate.push(o && o.type),
    showToast: (o) => log.toast.push(o.title),
    navigateTo: (o) => log.navigateTo.push(o.url),
    redirectTo: (o) => log.redirectTo.push(o.url),
    switchTab: (o) => log.switchTab.push(o.url),
    navigateBack: () => log.navigateBack.push(true),
    setNavigationBarTitle: (o) => log.title.push(o.title),
    getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 812 }),
    // older base libraries: pk.js falls back to it when getWindowInfo is missing
    getSystemInfoSync: () => ({ statusBarHeight: 44, windowWidth: 812 }),
    getMenuButtonBoundingClientRect: () => ({ left: 700, right: 780, top: 48, bottom: 80 })
  };
  const app = { globalData: {} };
  const rt = { wx, app, log, storage, contexts, pageDef: null };
  global.wx = wx;
  global.getApp = () => app;
  // Page()/Component() register their definition; loadPage() hands it back.
  global.Page = (def) => { rt.pageDef = def; return def; };
  global.Component = (def) => { rt.pageDef = def; return def; };
  global.App = (def) => Object.assign(app, def);
  return rt;
}

function setPath(obj, key, value) {
  const parts = key.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    cur = cur[parts[i]];
    if (cur == null) throw new Error(`setData: path "${key}" does not exist`);
  }
  cur[parts[parts.length - 1]] = value;
}

// Turn a Page/Component definition into an instance with its own data.
function instantiate(def) {
  const inst = Object.create(def);
  inst.data = JSON.parse(JSON.stringify(def.data || {}));
  inst.setData = function setData(patch) {
    for (const [k, v] of Object.entries(patch)) setPath(this.data, k, v);
  };
  // Components keep their handlers under `methods`; the runtime copies them onto the instance.
  if (def.methods) Object.assign(inst, def.methods);
  return inst;
}

// Load a page (or component) controller under a fresh runtime and return { page, rt }.
function loadPage(rel, opts) {
  const rt = createRuntime(opts);
  freshRequire(rel);
  if (!rt.pageDef) throw new Error(`${rel} did not call Page() or Component()`);
  return { page: instantiate(rt.pageDef), rt };
}

const tap = (dataset) => ({ currentTarget: { dataset } });
const correctIdx = (side) => side.q.opts.findIndex((o) => o.isCorrect);
const wrongIdx = (side) => side.q.opts.findIndex((o) => !o.isCorrect);
const settle = () => Promise.resolve().then(() => Promise.resolve());

module.exports = { ROOT, freshRequire, createRuntime, instantiate, loadPage, tap, correctIdx, wrongIdx, settle };
