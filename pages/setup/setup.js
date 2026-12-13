const { WORDBANKS, PETS, TOTAL_WORDS, getPet } = require("../../utils/data.js");
const store = require("../../utils/store.js");
const audio = require("../../utils/audio.js");

Page({
  data: {
    target: "arena", // "arena" 单词擂台 | "match" 单词消消乐
    mode: "pk",
    aiDiff: "normal",
    arenaBankId: "primary",
    arenaUnitIdx: -1,
    questionType: "mixed",
    weakFirst: true,
    totalWords: TOTAL_WORDS,
    pets: PETS,
    p1Pet: PETS[0],
    p2Pet: PETS[1],
    banks: []
  },

  onLoad(opts) {
    const target = opts && opts.target === "match" ? "match" : "arena";
    this.setData({ target });
    wx.setNavigationBarTitle({
      title: target === "match" ? "单词消消乐 · 选词库" : "单词擂台 · 备战"
    });
  },

  onShow() {
    const s = store.getState();
    const banks = WORDBANKS.map((b) => ({ id: b.id, stage: b.stage, title: b.title, count: b.words.length }));
    // 错词本常驻显示；没有错词时置灰并提示
    const wrongCount = (s.wrongWords || []).length;
    banks.push({
      id: "wrongbook",
      stage: "复习",
      title: "我的错词本",
      count: wrongCount,
      empty: wrongCount === 0
    });
    const bankId = s.arenaBankId || "primary";
    this.setData({
      mode: s.arenaMode || "pk",
      aiDiff: s.aiDiff || "normal",
      arenaBankId: bankId,
      arenaUnitIdx: s.arenaUnitIdx !== undefined ? s.arenaUnitIdx : -1,
      questionType: s.questionType || "mixed",
      weakFirst: s.weakFirst !== false,
      p1Pet: getPet(s.p1Pet),
      p2Pet: getPet(s.p2Pet),
      banks
    });
  },

  setMode(e) {
    const mode = e.currentTarget.dataset.mode;
    audio.vibrate("light");
    store.updateState({ arenaMode: mode });
    this.setData({ mode });
  },

  pickPet(e) {
    const { side, id } = e.currentTarget.dataset;
    audio.vibrate("light");
    if (side === "p1") {
      store.updateState({ p1Pet: id });
      this.setData({ p1Pet: getPet(id) });
    } else {
      store.updateState({ p2Pet: id });
      this.setData({ p2Pet: getPet(id) });
    }
  },

  setDiff(e) {
    const aiDiff = e.currentTarget.dataset.diff;
    audio.vibrate("light");
    store.updateState({ aiDiff });
    this.setData({ aiDiff });
  },

  pickBank(e) {
    const { id, empty } = e.currentTarget.dataset;
    if (id === "wrongbook" && empty) {
      audio.vibrate("light");
      wx.showToast({ title: "还没有错词，先去打一局吧", icon: "none" });
      return;
    }
    audio.vibrate("light");
    store.updateState({ arenaBankId: id, arenaUnitIdx: -1 });
    this.setData({ arenaBankId: id, arenaUnitIdx: -1 });
  },

  setQType(e) {
    const questionType = e.currentTarget.dataset.qt;
    audio.vibrate("light");
    store.updateState({ questionType });
    this.setData({ questionType });
  },

  toggleWeakFirst() {
    const weakFirst = !this.data.weakFirst;
    audio.vibrate("light");
    store.updateState({ weakFirst });
    this.setData({ weakFirst });
  },

  startBattle() {
    audio.vibrate("heavy");
    if (this.data.target === "match") {
      wx.navigateTo({ url: "/pages/match/match" });
      return;
    }
    const url = this.data.mode === "pk" ? "/pages/pk/pk" : "/pages/solo/solo";
    wx.navigateTo({ url });
  }
});
