const store = require("../../utils/store.js");
const audio = require("../../utils/audio.js");

Page({
  data: {
    res: {},
    headline: "本局结束！",
    won: true,
    mastered: 0,
    missed: []
  },

  onLoad() {
    const res = getApp().globalData.lastResult || { mode: "solo", won: true, coinsEarned: 80, missedWords: [] };
    let headline = "挑战完成！";
    if (res.mode === "pk") {
      headline = res.winner === "draw"
        ? "势均力敌 · 平局！"
        : res.winner === "p1"
          ? `P1 ${res.p1Pet.name} 冲顶夺冠！`
          : `P2 ${res.p2Pet.name} 冲顶夺冠！`;
    } else if (res.mode === "match") {
      headline = res.won ? "消消乐通关！" : "时间到，再试一次！";
    } else {
      headline = res.won ? "单机冲顶胜利！" : "差一点点，加油！";
    }
    // 是否胜利：PK 看 winner，其余看 won
    const won = res.mode === "pk" ? res.winner === "p1" || res.winner === "p2" : res.won !== false;

    this.setData({
      res,
      headline,
      won,
      mastered: store.getMasteredCount(),
      missed: (res.missedWords || []).slice(0, 4)
    });
  },

  speak(e) { audio.speak(e.currentTarget.dataset.word); },

  playAgain() {
    const mode = this.data.res.mode;
    const url = mode === "pk" ? "/pages/pk/pk" : mode === "match" ? "/pages/match/match" : "/pages/solo/solo";
    wx.redirectTo({ url });
  },

  goHome() {
    wx.switchTab({ url: "/pages/index/index" });
  },

  onShareAppMessage() {
    return {
      title: `${this.data.headline} 我在《英语奇遇记》已掌握 ${this.data.mastered} 词，来挑战！`,
      path: "/pages/index/index"
    };
  }
});
