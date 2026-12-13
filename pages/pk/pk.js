const { getPet, allWords, shuffle, findWord, WORDBANKS } = require("../../utils/data.js");
const store = require("../../utils/store.js");
const audio = require("../../utils/audio.js");
const AUDIO_MAP = require("../../utils/audio_map.js");

// 错词本不足 20 词时用基础词补齐，并明确提示（不再静默换成全库）
function buildPool(state) {
  let words, notice = "";
  if (state.arenaBankId === "wrongbook") {
    const real = (state.wrongWords || []).map(findWord).filter(Boolean);
    if (real.length < 20) {
      const fill = shuffle(WORDBANKS[0].words.filter((w) => !(state.wrongWords || []).includes(w.en)))
        .slice(0, 20 - real.length);
      words = real.concat(fill);
      notice = `错词本仅 ${real.length} 词，已补充 ${fill.length} 个基础词`;
    } else {
      words = real;
    }
  } else {
    words = store.getWordsByBank(state.arenaBankId, state.arenaUnitIdx);
  }
  if (!words || words.length < 2) words = allWords().slice(0, 20);
  return { words, notice };
}

// 错词优先：错词 > 未学 > 熟悉度低；同级内随机
function prioritize(words, state) {
  const arr = shuffle(words);
  if (!state.weakFirst) return arr;
  const wrong = state.wrongWords || [];
  const mastery = state.wordMastery || {};
  const score = (w) => {
    if (wrong.includes(w.en)) return 0;
    const m = mastery[w.en];
    return m === undefined ? 1 : Math.min(4, m + 1);
  };
  return arr
    .map((w, i) => ({ w, k: score(w), i }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((o) => o.w);
}

function mkSide(queue) {
  return {
    queue, idx: 0, q: null, locked: false, done: false,
    right: 0, wrong: 0, combo: 0, charge: 0,
    shield: false, boost: false, elimIdx: -1, bubbles: 0, flash: null
  };
}

Page({
  data: {
    keys: ["A", "B", "C", "D"],
    total: 10,
    banner: "预备 —— 开始！",
    navPad: 0, hudRight: 0,
    p1Pet: {}, p2Pet: {},
    p1Pose: "idle", p2Pose: "idle",
    p1Float: "", p2Float: "",
    p1Pct: 0, p2Pct: 0,
    beamDir: "", beamColor: "#FF7847", shakeOn: false, koState: null,
    p1: mkSide([]), p2: mkSide([])
  },

  onLoad() {
    const s = store.getState();
    const built = buildPool(s);
    this.pool = built.words;
    this.notice = built.notice;
    this.qType = s.questionType || "mixed";

    // 两人各 N 题，绝不重复；交替发牌保证难度相当
    const N = Math.max(1, Math.min(10, Math.floor(this.pool.length / 2)));
    const ordered = prioritize(this.pool, s);
    const q1 = [], q2 = [];
    for (let i = 0; i < N; i++) { q1.push(ordered[i * 2]); q2.push(ordered[i * 2 + 1]); }

    // 状态栏与右上角胶囊安全区（自定义导航栏页面必须自行避让）
    let navPad = 0, hudRight = 0;
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      navPad = info.statusBarHeight || 0;
      if (typeof wx.getMenuButtonBoundingClientRect === "function") {
        const rect = wx.getMenuButtonBoundingClientRect();
        hudRight = Math.max(0, info.windowWidth - rect.left + 8);
      }
    } catch (e) {}

    this.missedWords = [];
    this.stats = { p1: { right: 0, maxCombo: 0, times: [] }, p2: { right: 0, maxCombo: 0, times: [] } };

    this.setData({
      p1Pet: getPet(s.p1Pet),
      p2Pet: getPet(s.p2Pet),
      total: N,
      navPad,
      hudRight,
      p1: mkSide(q1),
      p2: mkSide(q2)
    });
    this.loadQuestion("p1");
    this.loadQuestion("p2");

    if (this.notice) {
      setTimeout(() => wx.showToast({ title: this.notice, icon: "none", duration: 2600 }), 300);
    }

    // 预加载小学看图分包 + 本局会用到的音频分包，保证图片与第一题发音秒出
    audio.loadAudioPackage("pics");
    const pkgs = {};
    q1.concat(q2).forEach((w) => {
      const pkg = AUDIO_MAP[w.en];
      if (pkg) pkgs[pkg] = true;
    });
    Object.keys(pkgs).forEach((pkg) => audio.loadAudioPackage(pkg));
  },

  onUnload() { this.clearTimers(); },
  clearTimers() {
    if (this._nextTo) { clearTimeout(this._nextTo); this._nextTo = null; }
  },

  buildQuestion(word) {
    const dist = shuffle(this.pool.filter((w) => w.en !== word.en)).slice(0, 3);
    // 小学看图分类：直接展示可爱绘本插图，下面 4 个按钮出英文单词
    if (word.pic) {
      return {
        word, pic: word.pic, promptMain: "", promptSub: "",
        opts: shuffle([word].concat(dist)).map((w) => ({ en: w.en, label: w.en, isCorrect: w.en === word.en }))
      };
    }
    const type = this.qType === "mixed" ? (Math.random() < 0.65 ? "en2zh" : "zh2en") : this.qType;
    return {
      word, pic: "",
      promptMain: type === "zh2en" ? word.zh : word.en,
      promptSub: type === "zh2en" ? "" : word.ph,
      opts: shuffle([word].concat(dist)).map((w) => ({
        en: w.en, label: type === "zh2en" ? w.en : w.zh, isCorrect: w.en === word.en
      }))
    };
  },

  // 各自独立加载下一题（互不等待，卡住的一方保持不动）
  loadQuestion(side) {
    const me = this.data[side];
    if (me.idx >= this.data.total) { this.finish(side); return; }
    this.setData({
      [`${side}.q`]: this.buildQuestion(me.queue[me.idx]),
      [`${side}.locked`]: false,
      [`${side}.elimIdx`]: -1,
      [`${side}.flash`]: null
    });
    this.qStart = this.qStart || {};
    this.qStart[side] = Date.now();
  },

  speakWord(e) { audio.speak(e.currentTarget.dataset.word); },

  castSkill(e) {
    const side = e.currentTarget.dataset.side;
    const oppSide = side === "p1" ? "p2" : "p1";
    const me = this.data[side];
    const pet = side === "p1" ? this.data.p1Pet : this.data.p2Pet;
    if (this.data.koState || me.done || me.charge < 3) return;

    audio.vibrate("heavy");
    audio.playSfx("click");
    const patch = { [`${side}.charge`]: 0, [`${side}Pose`]: "attack", [`${side}Float`]: `⚡${pet.skillName}!` };
    if (pet.skillId === "eliminate") {
      const ws = me.q.opts.map((o, i) => (!o.isCorrect ? i : -1)).filter((i) => i >= 0);
      patch[`${side}.elimIdx`] = ws[Math.floor(Math.random() * ws.length)];
    } else if (pet.skillId === "shield") patch[`${side}.shield`] = true;
    else if (pet.skillId === "boost") patch[`${side}.boost`] = true;
    else if (pet.skillId === "bubble") patch[`${oppSide}.bubbles`] = 3;
    this.setData(patch);
    setTimeout(() => this.setData({ [`${side}Pose`]: "idle", [`${side}Float`]: "" }), 600);
  },

  popBubble(e) {
    const side = e.currentTarget.dataset.side;
    audio.vibrate("light");
    this.setData({ [`${side}.bubbles`]: Math.max(0, this.data[side].bubbles - 1) });
  },

  onAnswer(e) {
    const { side, idx } = e.currentTarget.dataset;
    const oppSide = side === "p1" ? "p2" : "p1";
    const me = this.data[side];
    const pet = side === "p1" ? this.data.p1Pet : this.data.p2Pet;
    if (this.data.koState || me.done || me.locked || me.bubbles > 0 || idx === me.elimIdx) return;
    const opt = me.q.opts[idx];
    if (!opt) return;
    const elapsed = (Date.now() - (this.qStart && this.qStart[side] ? this.qStart[side] : Date.now())) / 1000;

    if (opt.isCorrect) {
      // 答对：自己前进 1 格（有 boost 则 2 格），并向对手发冲击波
      const step = me.boost ? 2 : 1;
      const nextIdx = Math.min(this.data.total, me.idx + step);
      const nextCombo = me.combo + 1;
      this.stats[side].right += 1;
      this.stats[side].times.push(elapsed);
      this.stats[side].maxCombo = Math.max(this.stats[side].maxCombo, nextCombo);

      audio.vibrate("light");
      audio.playSfx("correct");
      audio.speak(me.q.word.en);
      store.recordWord(me.q.word.en, true, elapsed > 4.2);

      const patch = {
        [`${side}.idx`]: nextIdx,
        [`${side}.combo`]: nextCombo,
        [`${side}.charge`]: Math.min(3, me.charge + 1),
        [`${side}.boost`]: false,
        [`${side}Pose`]: "attack",
        [`${side}Float`]: `+${step} 格!`,
        [`${side}Pct`]: Math.round((nextIdx / this.data.total) * 100),
        beamDir: side === "p1" ? "r" : "l",
        beamColor: pet.beamColor || "#FF6B4A",
        banner: `⚡ ${side.toUpperCase()} ${pet.name}答对，前进 ${step} 格！`
      };
      this.setData(patch);

      // 命中对手：受击后仰 + 震屏
      setTimeout(() => {
        this.setData({
          [`${oppSide}Pose`]: "hit",
          [`${oppSide}Float`]: "💥 被击中!",
          shakeOn: true,
          beamDir: ""
        });
        setTimeout(() => this.setData({
          [`${side}Pose`]: "idle", [`${side}Float`]: "",
          [`${oppSide}Pose`]: "idle", [`${oppSide}Float`]: "",
          shakeOn: false
        }), 380);
      }, 280);

      // 先冲线者立刻获胜
      if (nextIdx >= this.data.total) {
        this.setData({ [`${side}.done`]: true });
        this.clearTimers();
        this._nextTo = setTimeout(() => this.finish(side), 420);
        return;
      }
      this.clearTimers();
      this._nextTo = setTimeout(() => this.loadQuestion(side), 260);
      return;
    }

    // 答错：原地不动，锁定 0.8 秒后重答（选项重洗防盲点）
    this.stats[side].times.push(elapsed);
    audio.vibrate("heavy");
    audio.playSfx("wrong");
    store.recordWord(me.q.word.en, false);
    this.missedWords.push(Object.assign({}, me.q.word, { who: `${side.toUpperCase()} 答错` }));

    if (me.shield) {
      audio.playSfx("correct");
      this.setData({ [`${side}.shield`]: false, [`${side}Float`]: "🛡️ 护盾免罚!" });
      setTimeout(() => this.setData({ [`${side}Float`]: "" }), 700);
      return;
    }

    this.setData({
      [`${side}.wrong`]: me.wrong + 1,
      [`${side}.combo`]: 0,
      [`${side}.locked`]: true,
      [`${side}.flash`]: { picked: idx, correct: me.q.opts.findIndex((o) => o.isCorrect) },
      [`${side}Pose`]: "hit",
      [`${side}Float`]: "答错 · 停 0.8s",
      banner: `💥 ${side.toUpperCase()} 答错，原地停 0.8 秒`
    });
    this.clearTimers();
    this._nextTo = setTimeout(() => {
      this.setData({ [`${side}Pose`]: "idle", [`${side}Float`]: "" });
      this.loadQuestion(side);
    }, 800);
  },

  finish(winner) {
    if (this.data.koState) return;
    this.clearTimers();

    const st = store.getState();
    store.updateState({ coins: st.coins + 80 });
    const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : "—");
    getApp().globalData.lastResult = {
      mode: "pk", winner, p1Pet: this.data.p1Pet, p2Pet: this.data.p2Pet,
      p1Stats: { steps: this.data.p1.idx, right: this.stats.p1.right, avg: avg(this.stats.p1.times), maxCombo: this.stats.p1.maxCombo },
      p2Stats: { steps: this.data.p2.idx, right: this.stats.p2.right, avg: avg(this.stats.p2.times), maxCombo: this.stats.p2.maxCombo },
      missedWords: this.missedWords, coinsEarned: 80
    };

    audio.vibrate("heavy");
    this.setData({
      "p1.done": true,
      "p2.done": true,
      p1Pose: winner === "p1" ? "win" : "ko",
      p2Pose: winner === "p2" ? "win" : "ko",
      koState: {
        winner,
        winnerLabel: winner.toUpperCase(),
        winPet: winner === "p2" ? this.data.p2Pet : this.data.p1Pet
      }
    });
    this._nextTo = setTimeout(() => wx.redirectTo({ url: "/pages/result/result" }), 3000);
  },

  goResultNow() {
    this.clearTimers();
    wx.redirectTo({ url: "/pages/result/result" });
  },

  exitPK() { this.clearTimers(); wx.navigateBack(); }
});
