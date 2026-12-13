const { getPet, allWords, shuffle } = require("../../utils/data.js");
const store = require("../../utils/store.js");
const audio = require("../../utils/audio.js");
const AUDIO_MAP = require("../../utils/audio_map.js");

Page({
  data: {
    keys: ["A", "B", "C", "D"],
    round: 0, total: 10, mySteps: 0, aiSteps: 0,
    myPet: {}, aiPet: {}, q: { word: {}, opts: [] },
    answered: false, timeText: "8.0"
  },

  onLoad() {
    const s = store.getState();
    const pool = store.getWordsByBank(s.arenaBankId);
    this.pool = pool.length >= 6 ? pool : allWords();
    this.queue = shuffle(this.pool).slice(0, 10);
    this.qType = s.questionType || "mixed";
    this.aiAcc = { easy: 0.55, normal: 0.72, hard: 0.88 }[s.aiDiff || "normal"];
    this.missedWords = [];
    this.right = 0; this.combo = 0; this.maxCombo = 0; this.times = [];

    audio.loadAudioPackage("pics");
    const pkgs = {};
    this.queue.forEach((w) => { const pkg = AUDIO_MAP[w.en]; if (pkg) pkgs[pkg] = true; });
    Object.keys(pkgs).forEach((pkg) => audio.loadAudioPackage(pkg));

    this.setData({
      myPet: getPet(s.p1Pet),
      aiPet: getPet(s.p1Pet === "luna" ? "rex" : "luna"),
      total: this.queue.length
    });
    this.loadRound(0);
  },

  onUnload() { this.clearTimers(); },
  clearTimers() {
    if (this._int) { clearInterval(this._int); this._int = null; }
    if (this._to) { clearTimeout(this._to); this._to = null; }
  },

  loadRound(idx) {
    this.clearTimers();
    if (idx >= this.queue.length || this.data.mySteps >= 10 || this.data.aiSteps >= 10) {
      this.finish(); return;
    }
    const w = this.queue[idx];
    const dist = shuffle(this.pool.filter((x) => x.en !== w.en)).slice(0, 3);
    let qObj;
    if (w.pic) {
      qObj = {
        word: w, pic: w.pic, promptMain: "", promptSub: "",
        opts: shuffle([w].concat(dist)).map((x) => ({ en: x.en, label: x.en, isCorrect: x.en === w.en, picked: false }))
      };
    } else {
      let type = this.qType === "mixed" ? (Math.random() < 0.65 ? "en2zh" : "zh2en") : this.qType;
      qObj = {
        word: w, pic: "", promptMain: type === "zh2en" ? w.zh : w.en, promptSub: type === "zh2en" ? "" : w.ph,
        opts: shuffle([w].concat(dist)).map((x) => ({ en: x.en, label: type === "zh2en" ? x.en : x.zh, isCorrect: x.en === w.en, picked: false }))
      };
    }
    this.timeLeft = 8.0;
    this.setData({ round: idx, answered: false, timeText: "8.0", q: qObj });
    audio.speak(w.en);

    this._int = setInterval(() => {
      this.timeLeft = Math.max(0, this.timeLeft - 0.1);
      this.setData({ timeText: this.timeLeft.toFixed(1) });
      if (this.timeLeft <= 0) this.onPick({ currentTarget: { dataset: { idx: -1 } } });
    }, 100);
  },

  speakCur() { audio.speak(this.data.q.word.en); },

  onPick(e) {
    if (this.data.answered) return;
    this.clearTimers();
    const idx = e.currentTarget.dataset.idx;
    const opts = this.data.q.opts.slice();
    const opt = idx >= 0 ? Object.assign({}, opts[idx], { picked: true }) : null;
    if (opt) opts[idx] = opt;

    const elapsed = 8.0 - this.timeLeft;
    let mySteps = this.data.mySteps;
    let aiSteps = this.data.aiSteps;

    if (opt && opt.isCorrect) {
      this.right += 1; this.combo += 1; this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.times.push(elapsed);
      mySteps = Math.min(10, mySteps + 1);
      audio.vibrate("light");
      audio.playSfx("correct");
      store.recordWord(this.data.q.word.en, true, elapsed > 4.2);
    } else {
      this.combo = 0;
      audio.vibrate("heavy");
      audio.playSfx("wrong");
      store.recordWord(this.data.q.word.en, false);
      this.missedWords.push(Object.assign({}, this.data.q.word, { who: idx < 0 ? "超时" : "答错" }));
    }
    if (Math.random() < this.aiAcc) aiSteps = Math.min(10, aiSteps + 1);

    this.setData({ answered: true, "q.opts": opts, mySteps, aiSteps });
    this._to = setTimeout(() => this.loadRound(this.data.round + 1), 700);
  },

  finish() {
    this.clearTimers();
    const won = this.data.mySteps >= this.data.aiSteps;
    const coinsEarned = won ? 100 : 40;
    const st = store.getState();
    store.updateState({ coins: st.coins + coinsEarned });
    const avg = this.times.length ? (this.times.reduce((a, b) => a + b, 0) / this.times.length).toFixed(1) : "—";
    getApp().globalData.lastResult = {
      mode: "solo", won, p1Pet: this.data.myPet, right: this.right, total: Math.max(1, this.data.round),
      avg, maxCombo: this.maxCombo, missedWords: this.missedWords, coinsEarned
    };
    wx.redirectTo({ url: "/pages/result/result" });
  }
});
