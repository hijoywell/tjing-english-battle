// 微信小程序本地持久化存储封装（支持全量 5,601 词按学段 + 单元切片）
const { WORDBANKS, findWord, getBankSlice } = require("./data.js");

const STORE_KEY = "english_battle_mp_state_v2";

const DEFAULTS = {
  coins: 0,            // 累计学习金币（每局结算累加，只增不减）
  streak: 0,           // 连续学习天数（真实计算，断签归 1）
  dailyLearned: 0,     // 今日已练词数（跨天自动清零）
  dailyGoal: 25,
  p1Pet: "spark",
  p2Pet: "luna",
  wordMastery: {},
  wrongWords: [],
  dailyDate: "",       // YYYY-MM-DD：今日日期，用于跨天重置
  lastActiveDate: "",  // YYYY-MM-DD：上次学习日期，用于算连续天数
  matchLevel: 1,
  arenaMode: "pk",
  aiDiff: "normal",
  arenaBankId: "primary",
  primaryCatId: "animals", // 小学看图分类：animals | plants | veggies | fruits | school | vehicles | all
  arenaUnitIdx: -1, // 历史字段，Unit 分组已移除，恒为 -1
  weakFirst: true, // 错词优先：错词 > 未学 > 熟悉度低
  questionType: "mixed"
};

function dateStr(offsetDays) {
  const d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// 跨天自动清零「今日已练」
function rolloverDaily(s) {
  const today = dateStr(0);
  if (s.dailyDate === today) return s;
  s.dailyLearned = 0;
  s.dailyDate = today;
  saveState(s);
  return s;
}

// 连续学习天数：今天首次学习时 +1；昨天学过则续签，否则从 1 重来
function touchStreak(s) {
  const today = dateStr(0);
  if (s.lastActiveDate === today) return s;
  s.streak = s.lastActiveDate === dateStr(-1) ? (s.streak || 0) + 1 : 1;
  s.lastActiveDate = today;
  return s;
}

function getState() {
  let s;
  try {
    const saved = wx.getStorageSync(STORE_KEY);
    s = Object.assign({}, DEFAULTS, saved || {});
  } catch (e) {
    s = Object.assign({}, DEFAULTS);
  }
  return rolloverDaily(s);
}

function saveState(next) {
  try { wx.setStorageSync(STORE_KEY, next); } catch (e) {}
}

function updateState(patch) {
  const next = Object.assign({}, getState(), patch);
  saveState(next);
  return next;
}

function recordWord(en, isCorrect, slow) {
  const s = getState();
  const mastery = Object.assign({}, s.wordMastery);
  let wrongWords = (s.wrongWords || []).slice();
  const cur = mastery[en] || 0;

  touchStreak(s);
  if (isCorrect) {
    mastery[en] = Math.min(3, cur + 1);
    s.dailyLearned += 1;
    if (wrongWords.includes(en) && mastery[en] >= 2) {
      wrongWords = wrongWords.filter((w) => w !== en);
    }
  } else {
    mastery[en] = Math.max(0, cur - 1);
    if (!wrongWords.includes(en)) wrongWords.unshift(en);
  }
  if (slow && !wrongWords.includes(en)) wrongWords.unshift(en);

  s.wordMastery = mastery;
  s.wrongWords = wrongWords;
  saveState(s);
  return s;
}

function getMasteredCount(s) {
  const st = s || getState();
  return Object.values(st.wordMastery || {}).filter((v) => v >= 1).length;
}

function getRankTitle(s) {
  const m = getMasteredCount(s);
  if (m >= 200) return "钻石词王";
  if (m >= 80) return "铂金词匠";
  if (m >= 25) return "黄金词匠";
  return "元气词手";
}

function getWordsByBank(bankId, unitIdx, primaryCatId) {
  const s = getState();
  if (bankId === "wrongbook") {
    const list = (s.wrongWords || []).map(findWord).filter(Boolean);
    if (list.length >= 6) return list;
    const pad = WORDBANKS[0].words.filter((w) => !s.wrongWords.includes(w.en));
    return list.concat(pad.slice(0, Math.max(0, 12 - list.length)));
  }
  const uIdx = unitIdx !== undefined ? unitIdx : s.arenaUnitIdx;
  const pCat = primaryCatId !== undefined ? primaryCatId : s.primaryCatId;
  return getBankSlice(bankId, uIdx, pCat);
}

module.exports = {
  getState, saveState, updateState, recordWord,
  getMasteredCount, getRankTitle, getWordsByBank
};
