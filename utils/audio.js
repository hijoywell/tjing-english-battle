// 微信小程序音频引擎：全量 5,601 词离线美音（按分包按需加载）+ 柔和震动反馈
const AUDIO_MAP = require("./audio_map.js");

let innerAudio = null;
let muted = false;
const loadedPkgs = {};
const pending = {};

// 音效（主包内置，无需分包加载）
const SFX_SRC = {
  click: "/assets/sfx/click.mp3",      // 点击 / 选中
  correct: "/assets/sfx/correct.mp3",  // 答对
  wrong: "/assets/sfx/wrong.mp3"       // 答错
};
const sfxPool = {};

function loadAudioPackage(pkg) {
  if (!pkg) return Promise.resolve(false);
  if (loadedPkgs[pkg]) return Promise.resolve(true);
  if (pending[pkg]) return pending[pkg];
  pending[pkg] = new Promise((resolve) => {
    if (typeof wx.loadSubpackage !== "function") {
      loadedPkgs[pkg] = true;
      resolve(true);
      return;
    }
    wx.loadSubpackage({
      name: pkg,
      success: () => { loadedPkgs[pkg] = true; resolve(true); },
      fail: () => { resolve(false); }
    });
  });
  return pending[pkg];
}

function ensureAudio() {
  if (!innerAudio) {
    innerAudio = wx.createInnerAudioContext();
    innerAudio.onError(() => {});
  }
  return innerAudio;
}

function speak(word) {
  if (muted || !word) return;
  const clean = String(word).trim().toLowerCase();
  if (!/^[a-z]+$/.test(clean)) return;
  const pkg = AUDIO_MAP[clean];
  if (!pkg) return;

  loadAudioPackage(pkg).then((ok) => {
    if (!ok || muted) return;
    try {
      const a = ensureAudio();
      a.stop();
      a.src = `/subpackages/${pkg}/${clean}.mp3`;
      a.play();
    } catch (e) {}
  });
}

// 播放音效：click / correct / wrong
function playSfx(kind) {
  if (muted) return;
  const src = SFX_SRC[kind];
  if (!src) return;
  try {
    let a = sfxPool[kind];
    if (!a) {
      a = wx.createInnerAudioContext();
      a.src = src;
      a.onError(() => {});
      sfxPool[kind] = a;
    }
    a.stop();
    a.play();
  } catch (e) {}
}

function vibrate(type) {
  try {
    wx.vibrateShort({ type: type || "light" });
  } catch (e) {}
}

function toggleMute() {
  muted = !muted;
  if (muted) {
    if (innerAudio) { try { innerAudio.stop(); } catch (e) {} }
    Object.keys(sfxPool).forEach((k) => { try { sfxPool[k].stop(); } catch (e) {} });
  }
  return muted;
}

function isMuted() {
  return muted;
}

module.exports = { speak, playSfx, vibrate, toggleMute, isMuted, loadAudioPackage };
