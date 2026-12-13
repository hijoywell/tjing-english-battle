const { WORDBANKS, shuffle } = require("../../utils/data.js");
const store = require("../../utils/store.js");
const audio = require("../../utils/audio.js");
const AUDIO_MAP = require("../../utils/audio_map.js");

Page({
  data: {
    level: 1, bankTitle: "", score: 0, combo: 0, fever: false,
    pct: 0, timeText: "01:30", frozen: false,
    tiles: [], selectedIdx: -1,
    popText: "", popLeft: 50, popTop: 50,
    boosters: { hint: 3, shuffle: 2, freeze: 2 }
  },

  onLoad(opts) {
    const s = store.getState();
    // 与擂台共用「当前词库」选择（备战页统一设置），消消乐不再单独存一份
    this.bankId = (opts && opts.bankId) || s.arenaBankId || "primary";
    // 消消乐不按分类/单元切分：每局从所选词库全量随机抽词
    const pool = shuffle(store.getWordsByBank(this.bankId, -1, "all"));
    const BOARD = 24;                     // 2 列 × 12 行
    this.target = Math.min(15, pool.length);
    const chosen = pool.slice(0, this.target);
    const init = chosen.slice(0, Math.min(BOARD / 2, this.target));
    this.refill = chosen.slice(init.length);

    let tiles = shuffle(init.reduce((acc, w, i) => acc.concat(this.makePair(w, i)), []));
    while (tiles.length < BOARD) tiles.push(null);

    this.cleared = 0; this.maxCombo = 0; this.lastMatchAt = 0; this.timeLeft = 90; this.frozenUntil = 0;
    this.missedWords = [];

    const pkgs = {};
    chosen.forEach((w) => { const pkg = AUDIO_MAP[w.en]; if (pkg) pkgs[pkg] = true; });
    Object.keys(pkgs).forEach((pkg) => audio.loadAudioPackage(pkg));

    const bankTitle = this.bankId === "wrongbook"
      ? "错词清剿"
      : (WORDBANKS.find((b) => b.id === this.bankId)?.title || "小学必备词库");
    this.setData({ level: s.matchLevel || 1, bankTitle, tiles });

    this._int = setInterval(() => {
      if (Date.now() < this.frozenUntil) { this.setData({ frozen: true }); return; }
      this.timeLeft = Math.max(0, this.timeLeft - 1);
      const mm = String(Math.floor(this.timeLeft / 60)).padStart(2, "0");
      const ss = String(this.timeLeft % 60).padStart(2, "0");
      this.setData({ frozen: false, timeText: `${mm}:${ss}` });
      if (this.timeLeft <= 0) this.finish(false);
    }, 1000);
  },

  onUnload() { if (this._int) clearInterval(this._int); },

  makePair(w, i) {
    return [
      { uid: `${w.en}_en_${Math.random()}`, key: w.en, type: "en", word: w, hinted: false },
      { uid: `${w.en}_zh_${Math.random()}`, key: w.en, type: "zh", word: w, cIdx: i % 4, hinted: false }
    ];
  },

  tapTile(e) {
    if (this.busy) return;
    const idx = e.currentTarget.dataset.idx;
    const tiles = this.data.tiles.map((t) => (t ? Object.assign({}, t, { hinted: false }) : null));
    const cur = tiles[idx];
    if (!cur) return;

    if (cur.type === "en") audio.speak(cur.word.en);
    else audio.playSfx("click");
    audio.vibrate("light");

    if (this.data.selectedIdx === idx) { this.setData({ selectedIdx: -1, tiles }); return; }
    if (this.data.selectedIdx === -1) { this.setData({ selectedIdx: idx, tiles }); return; }

    const firstIdx = this.data.selectedIdx;
    const first = tiles[firstIdx];

    if (first && first.key === cur.key && first.type !== cur.type) {
      const now = Date.now();
      const combo = now - this.lastMatchAt < 4000 ? this.data.combo + 1 : 1;
      this.lastMatchAt = now;
      this.maxCombo = Math.max(this.maxCombo, combo);
      const fever = combo >= 5;
      const pts = (100 + combo * 20) * (fever ? 2 : 1);
      this.cleared += 1;
      audio.playSfx("correct");
      if (cur.type === "zh") audio.speak(cur.word.en);
      store.recordWord(cur.word.en, true);

      // 先播放消除爆裂动画 + 得分飘字，再补新方块
      this.busy = true;
      tiles[firstIdx] = Object.assign({}, tiles[firstIdx], { popping: true });
      tiles[idx] = Object.assign({}, tiles[idx], { popping: true });
      this.setData({
        tiles, selectedIdx: -1, combo, fever,
        score: this.data.score + pts,
        pct: Math.round((this.cleared / this.target) * 100),
        popText: `+${pts}`,
        popLeft: ((idx % 4) + 0.5) / 4 * 100,
        popTop: (Math.floor(idx / 4) + 0.5) / 5 * 100
      });

      setTimeout(() => {
        const before = this.data.tiles.map((t) => (t ? t.uid : null));
        const next = this.data.tiles.map((t) => (t ? Object.assign({}, t, { popping: false }) : null));

        // 1) 清空刚消掉的两格
        next[firstIdx] = null;
        next[idx] = null;

        // 2) 重力：每列向下压实（空格浮到顶部）
        this.applyGravity(next);

        // 3) 从顶部补位：新对子的英文/中文放进不同列，避免并排暴露
        while (this.refill.length > 0) {
          const nulls = [];
          for (let k = 0; k < next.length; k++) if (!next[k]) nulls.push(k);
          if (nulls.length < 2) break;
          const pair = this.makePair(this.refill.shift(), this.cleared);
          const colA = nulls.filter((k) => k % 2 === 0);
          const colB = nulls.filter((k) => k % 2 === 1);
          let a, b;
          if (colA.length && colB.length) { a = colA[0]; b = colB[0]; }
          else { a = nulls[0]; b = nulls[1]; }
          next[a] = pair[0];
          next[b] = pair[1];
        }

        // 4) 位置发生变化的格子播放掉落动画
        for (let k = 0; k < next.length; k++) {
          const nowUid = next[k] ? next[k].uid : null;
          if (before[k] !== nowUid && next[k]) {
            next[k] = Object.assign({}, next[k], { dropping: true });
          }
        }
        this.busy = false;
        this.setData({ tiles: next, popText: "" });
        setTimeout(() => {
          const cleaned = this.data.tiles.map((t) => (t && t.dropping ? Object.assign({}, t, { dropping: false }) : t));
          this.setData({ tiles: cleaned });
        }, 380);
        if (this.cleared >= this.target) setTimeout(() => this.finish(true), 320);
      }, 280);
    } else {
      audio.vibrate("heavy");
      audio.playSfx("wrong");
      this.setData({ selectedIdx: -1, combo: 0, fever: false, tiles });
    }
  },

  useBooster(e) {
    const kind = e.currentTarget.dataset.kind;
    const boosters = Object.assign({}, this.data.boosters);
    if (boosters[kind] <= 0) { wx.showToast({ title: "道具已用完", icon: "none" }); return; }
    boosters[kind] -= 1;
    audio.vibrate("light");

    let tiles = this.data.tiles.slice();
    if (kind === "hint") {
      for (let i = 0; i < tiles.length; i++) {
        if (!tiles[i]) continue;
        const j = tiles.findIndex((b, k) => k !== i && b && b.key === tiles[i].key);
        if (j !== -1) {
          tiles[i] = Object.assign({}, tiles[i], { hinted: true });
          tiles[j] = Object.assign({}, tiles[j], { hinted: true });
          audio.speak(tiles[i].word.en);
          break;
        }
      }
    } else if (kind === "shuffle") {
      const act = shuffle(tiles.filter(Boolean));
      tiles = tiles.map((t) => (t ? act.shift() : null));
    } else if (kind === "freeze") {
      this.frozenUntil = Date.now() + 10000;
      this.setData({ frozen: true });
    }
    this.setData({ boosters, tiles, selectedIdx: -1 });
  },

  finish(won) {
    if (this._int) clearInterval(this._int);
    const st = store.getState();
    const coinsEarned = won ? 90 : 25;
    store.updateState({ coins: st.coins + coinsEarned, matchLevel: won ? (st.matchLevel || 1) + 1 : st.matchLevel });
    getApp().globalData.lastResult = {
      mode: "match", won, cleared: this.cleared, target: this.target,
      score: this.data.score, maxCombo: this.maxCombo, coinsEarned, missedWords: this.missedWords
    };
    wx.redirectTo({ url: "/pages/result/result" });
  }
});
