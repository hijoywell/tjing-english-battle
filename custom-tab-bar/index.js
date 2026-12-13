const store = require("../utils/store.js");
const audio = require("../utils/audio.js");

const PAGES = ["/pages/index/index", "/pages/wrongbook/wrongbook"];

Component({
  data: {
    selected: 0,
    wrongCount: 0,
    muted: false
  },

  lifetimes: {
    attached() {
      this.refresh();
    }
  },

  methods: {
    refresh() {
      const s = store.getState();
      this.setData({
        wrongCount: (s.wrongWords || []).length,
        muted: audio.isMuted()
      });
    },

    switchTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      if (index === this.data.selected) return;
      wx.switchTab({ url: PAGES[index] });
    },

    toggleMute() {
      const muted = audio.toggleMute();
      this.setData({ muted });
      wx.showToast({
        title: muted ? "已静音" : "已开启美音与音效",
        icon: "none"
      });
    }
  }
});
