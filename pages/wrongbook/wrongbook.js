const { findWord } = require("../../utils/data.js");
const store = require("../../utils/store.js");
const audio = require("../../utils/audio.js");

Page({
  data: { words: [] },

  onShow() {
    this.refresh();
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar) {
      tabBar.setData({ selected: 1 });
      if (typeof tabBar.refresh === "function") tabBar.refresh();
    }
  },

  refresh() {
    const s = store.getState();
    const words = (s.wrongWords || []).map(findWord).filter(Boolean);
    this.setData({ words });
  },

  speak(e) {
    audio.speak(e.currentTarget.dataset.word);
  },

  markMastered(e) {
    const en = e.currentTarget.dataset.word;
    const s = store.getState();
    const wrongWords = (s.wrongWords || []).filter((w) => w !== en);
    const wordMastery = Object.assign({}, s.wordMastery, { [en]: 3 });
    store.updateState({ wrongWords, wordMastery });
    audio.vibrate("light");
    wx.showToast({ title: `「${en}」已掌握 ✓`, icon: "none" });
    this.refresh();
  },

  goWrongMatch() {
    wx.navigateTo({ url: "/pages/match/match?bankId=wrongbook" });
  },

  goWrongArena() {
    store.updateState({ arenaBankId: "wrongbook" });
    wx.navigateTo({ url: "/pages/setup/setup" });
  }
});
