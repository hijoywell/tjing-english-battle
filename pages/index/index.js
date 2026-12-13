const { getPet } = require("../../utils/data.js");
const store = require("../../utils/store.js");
const audio = require("../../utils/audio.js");

const BANK_SHORT = {
  primary: "小学",
  junior: "初中",
  senior: "高中",
  cet4: "四级",
  wrongbook: "错词本"
};

Page({
  data: {
    state: {},
    pet: {},
    bankShort: "小学"
  },

  onShow() {
    const state = store.getState();
    this.setData({
      state,
      pet: getPet(state.p1Pet),
      bankShort: BANK_SHORT[state.arenaBankId] || "小学"
    });
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar) {
      tabBar.setData({ selected: 0 });
      if (typeof tabBar.refresh === "function") tabBar.refresh();
    }
  },

  goSetup() {
    audio.vibrate("light");
    wx.navigateTo({ url: "/pages/setup/setup" });
  },

  goMatch() {
    audio.vibrate("light");
    wx.navigateTo({ url: "/pages/setup/setup?target=match" });
  },

  onUpcomingTap() {
    wx.showToast({ title: "已收到许愿！下个版本优先上线听力冲刺 🎧", icon: "none" });
  },

  onShareAppMessage() {
    return {
      title: "英语奇遇记：来跟我 PK 背单词，3 分钟一局！",
      path: "/pages/index/index"
    };
  },

  onShareTimeline() {
    return {
      title: "英语奇遇记：边玩边记单词，小学/初中/高中/四级全都有"
    };
  }
});
