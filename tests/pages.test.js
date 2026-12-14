'use strict';
/*
 * Page-controller tests. These cover the behaviours that RELEASE.md used to ask
 * a human to verify by hand on a phone; what cannot be decided here (real
 * multi-touch, frame rate, safe-area on a real device) stays in the manual list.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshRequire, loadPage, tap, correctIdx, wrongIdx, settle } = require('./helpers/mini.js');

const APP_PAGES = ['index', 'setup', 'pk', 'solo', 'match', 'wrongbook', 'result'];

function boot(rel, { state = {}, opts, load = {} } = {}) {
  const { page, rt } = loadPage(rel, opts);
  const store = require('../utils/store.js'); // the same instance the page loaded
  if (Object.keys(state).length) store.updateState(state);
  if (page.onLoad) page.onLoad(load);
  if (page.onShow) page.onShow();
  return { page, rt, store };
}

test('every page controller loads and shows without throwing', () => {
  for (const name of APP_PAGES) {
    const { page } = boot(`pages/${name}/${name}.js`);
    assert.ok(page.data, `${name} has no data`);
  }
});

test('home: shows the saved state and the chosen pet', () => {
  const { page } = boot('pages/index/index.js', { state: { p1Pet: 'rex', arenaBankId: 'senior', coins: 240 } });
  assert.equal(page.data.pet.id, 'rex');
  assert.equal(page.data.state.coins, 240);
  assert.equal(page.data.bankShort, '高中');
  assert.match(page.onShareAppMessage().title, /英语奇遇记/);
  assert.match(page.onShareTimeline().title, /英语奇遇记/);
});

test('home: buttons navigate to setup', () => {
  const { page, rt } = boot('pages/index/index.js');
  page.goSetup();
  page.goMatch();
  assert.deepEqual(rt.log.navigateTo, ['/pages/setup/setup', '/pages/setup/setup?target=match']);
});

test('setup: lists the five banks plus the wrong book, and blocks an empty wrong book', () => {
  const { page, rt } = boot('pages/setup/setup.js', { state: { wrongWords: ['apple', 'pear'] } });
  assert.deepEqual(page.data.banks.map((b) => b.id), ['primary', 'junior', 'senior', 'cet4', 'cet6', 'wrongbook']);
  const wb = page.data.banks[5];
  assert.equal(wb.count, 2);
  assert.equal(wb.empty, false);

  page.pickBank(tap({ id: 'cet6', empty: false }));
  assert.equal(page.data.arenaBankId, 'cet6');

  const empty = boot('pages/setup/setup.js');
  empty.page.pickBank(tap({ id: 'wrongbook', empty: true }));
  assert.equal(empty.page.data.arenaBankId, 'primary');
  assert.equal(empty.rt.log.toast.length, 1);
});

test('setup: pets, mode, question type and weak-first are saved', () => {
  const { page, store } = boot('pages/setup/setup.js');
  page.pickPet(tap({ side: 'p2', id: 'wukong' }));
  page.setMode(tap({ mode: 'solo' }));
  page.setQType(tap({ qt: 'zh2en' }));
  page.toggleWeakFirst();
  const s = store.getState();
  assert.equal(s.p2Pet, 'wukong');
  assert.equal(s.arenaMode, 'solo');
  assert.equal(s.questionType, 'zh2en');
  assert.equal(s.weakFirst, false);
  assert.equal(page.data.p2Pet.id, 'wukong');
});

test('setup: start routes by target and mode', () => {
  assert.deepEqual(boot('pages/setup/setup.js').rt.log.navigateTo, [], 'no navigation before start');
  const pk = boot('pages/setup/setup.js');
  pk.page.startBattle();
  assert.deepEqual(pk.rt.log.navigateTo, ['/pages/pk/pk']);

  const solo = boot('pages/setup/setup.js', { state: { arenaMode: 'solo' } });
  solo.page.startBattle();
  assert.deepEqual(solo.rt.log.navigateTo, ['/pages/solo/solo']);

  const match = boot('pages/setup/setup.js', { load: { target: 'match' } });
  assert.equal(match.page.data.target, 'match');
  match.page.startBattle();
  assert.deepEqual(match.rt.log.navigateTo, ['/pages/match/match']);
});

// ---- PK ----------------------------------------------------------------------
test('pk: deals the same number of non-overlapping questions to both sides', () => {
  const { page, rt } = boot('pages/pk/pk.js', { state: { arenaBankId: 'cet4' } });
  const { p1, p2, total } = page.data;
  assert.equal(total, 10);
  assert.equal(p1.queue.length, 10);
  assert.equal(p2.queue.length, 10);
  const q1 = p1.queue.map((w) => w.en);
  const q2 = p2.queue.map((w) => w.en);
  assert.equal(new Set(q1.concat(q2)).size, 20, 'no word is dealt twice');
  assert.equal(p1.q.word.en, q1[0]);
  assert.equal(p2.q.word.en, q2[0]);
  assert.equal(page.data.navPad, 44);
  assert.equal(page.data.hudRight, 120);
  assert.ok(rt.log.loadSubpackage.includes('pics'), 'picture subpackage is preloaded');
  const AUDIO_MAP = require('../utils/audio_map.js');
  for (const en of q1.concat(q2)) assert.ok(rt.log.loadSubpackage.includes(AUDIO_MAP[en]), `audio for ${en} is preloaded`);
});

test('pk: every question has four options with exactly one right answer', () => {
  const { page } = boot('pages/pk/pk.js');
  for (const side of [page.data.p1, page.data.p2]) {
    assert.equal(side.q.opts.length, 4);
    assert.equal(side.q.opts.filter((o) => o.isCorrect).length, 1);
    assert.equal(side.q.opts.find((o) => o.isCorrect).en, side.q.word.en);
  }
});

test('pk: a correct answer advances one step, fires the beam and shakes the opponent', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { page, store } = boot('pages/pk/pk.js');
  const first = page.data.p1.q.word.en;
  page.onAnswer(tap({ side: 'p1', idx: correctIdx(page.data.p1) }));
  assert.equal(page.data.p1.idx, 1);
  assert.equal(page.data.p1.combo, 1);
  assert.equal(page.data.p1.charge, 1);
  assert.equal(page.data.p1Pose, 'attack');
  assert.equal(page.data.beamDir, 'r');
  assert.equal(page.data.p1Pct, 10);
  assert.equal(page.data.p2.idx, 0, 'the opponent does not move');
  assert.equal(store.getState().wordMastery[first], 1);

  t.mock.timers.tick(280);
  assert.equal(page.data.p2Pose, 'hit');
  assert.equal(page.data.shakeOn, true);
  t.mock.timers.tick(380);
  assert.equal(page.data.shakeOn, false);
  assert.equal(page.data.p1Pose, 'idle');

  t.mock.timers.tick(1);
  assert.notEqual(page.data.p1.q.word.en, first, 'the next question is loaded');
  assert.equal(page.data.p1.locked, false);
});

test('pk: a wrong answer holds the side for 0.8 s, then deals a fresh question', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { page, store } = boot('pages/pk/pk.js');
  const word = page.data.p1.q.word.en;
  page.onAnswer(tap({ side: 'p1', idx: wrongIdx(page.data.p1) }));
  assert.equal(page.data.p1.idx, 0);
  assert.equal(page.data.p1.wrong, 1);
  assert.equal(page.data.p1.combo, 0);
  assert.equal(page.data.p1.locked, true);
  assert.equal(page.data.p1.flash.picked, wrongIdx(page.data.p1));
  assert.deepEqual(store.getState().wrongWords, [word]);

  page.onAnswer(tap({ side: 'p1', idx: correctIdx(page.data.p1) }));
  assert.equal(page.data.p1.idx, 0, 'input is ignored while locked');

  t.mock.timers.tick(800);
  assert.equal(page.data.p1.locked, false);
  assert.equal(page.data.p1.flash, null);
  assert.equal(page.data.p1.q.word.en, word, 'the same word is asked again');
});

test('pk: skills need three charges; shield cancels the next wrong answer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { page, store } = boot('pages/pk/pk.js', { state: { p1Pet: 'luna' } });
  page.castSkill(tap({ side: 'p1' }));
  assert.equal(page.data.p1.shield, false, 'not charged yet');

  for (let i = 0; i < 3; i += 1) {
    page.onAnswer(tap({ side: 'p1', idx: correctIdx(page.data.p1) }));
    t.mock.timers.tick(1000);
  }
  assert.equal(page.data.p1.charge, 3);
  page.castSkill(tap({ side: 'p1' }));
  assert.equal(page.data.p1.charge, 0);
  assert.equal(page.data.p1.shield, true);

  const word = page.data.p1.q.word.en;
  page.onAnswer(tap({ side: 'p1', idx: wrongIdx(page.data.p1) }));
  assert.equal(page.data.p1.shield, false);
  assert.equal(page.data.p1.wrong, 0, 'the penalty is cancelled');
  assert.equal(page.data.p1.locked, false);
  assert.deepEqual(store.getState().wrongWords, [word], 'the word is still filed as wrong: the shield cancels the lock, not the record');
});

test('pk: eliminate crosses out one wrong option and bubbles block input', () => {
  const { page } = boot('pages/pk/pk.js', { state: { p1Pet: 'spark' } });
  page.setData({ 'p1.charge': 3, 'p1.bubbles': 2 });
  page.castSkill(tap({ side: 'p1' }));
  assert.ok(page.data.p1.elimIdx >= 0);
  assert.equal(page.data.p1.q.opts[page.data.p1.elimIdx].isCorrect, false);
  const before = page.data.p1.idx;
  page.onAnswer(tap({ side: 'p1', idx: page.data.p1.elimIdx }));
  assert.equal(page.data.p1.idx, before, 'the crossed-out option cannot be chosen');

  page.popBubble(tap({ side: 'p1' }));
  assert.equal(page.data.p1.bubbles, 1);
  page.onAnswer(tap({ side: 'p1', idx: correctIdx(page.data.p1) }));
  assert.equal(page.data.p1.idx, before, 'bubbles block answering');
});

test('pk: the first side to finish wins, shows the K.O. panel and redirects once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { page, rt, store } = boot('pages/pk/pk.js');
  for (let i = 0; i < 9; i += 1) {
    page.onAnswer(tap({ side: 'p1', idx: correctIdx(page.data.p1) }));
    t.mock.timers.tick(260);
  }
  assert.equal(page.data.koState, null);
  page.onAnswer(tap({ side: 'p1', idx: correctIdx(page.data.p1) }));
  assert.equal(page.data.p1.idx, 10);
  assert.equal(page.data.koState, null, 'the K.O. waits for the finishing animation');
  t.mock.timers.tick(420);
  assert.equal(page.data.koState.winner, 'p1');
  assert.equal(page.data.p1Pose, 'win');
  assert.equal(page.data.p2Pose, 'ko');
  assert.equal(page.data.p1.done, true);
  assert.equal(page.data.p2.done, true);
  assert.equal(rt.app.globalData.lastResult.mode, 'pk');
  assert.equal(rt.app.globalData.lastResult.p1Stats.steps, 10);
  assert.equal(store.getState().coins, 80);

  page.onAnswer(tap({ side: 'p2', idx: correctIdx(page.data.p2) }));
  assert.equal(page.data.koState.winner, 'p1', 'no input after the K.O.');
  t.mock.timers.tick(3000);
  assert.deepEqual(rt.log.redirectTo, ['/pages/result/result']);

  page.goResultNow();
  assert.deepEqual(rt.log.redirectTo, ['/pages/result/result', '/pages/result/result']);
});

test('pk: a thin wrong book is padded to 20 words and says so', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { page, rt } = boot('pages/pk/pk.js', { state: { arenaBankId: 'wrongbook', wrongWords: ['apple', 'pear'] } });
  assert.equal(page.pool.length, 20);
  assert.equal(page.pool.slice(0, 2).map((w) => w.en).join(), 'apple,pear');
  t.mock.timers.tick(300);
  assert.equal(rt.log.toast.length, 1);
  assert.match(rt.log.toast[0], /错词本仅 2 词/);
});

test('pk: exit leaves the page', () => {
  const { page, rt } = boot('pages/pk/pk.js');
  page.exitPK();
  assert.equal(rt.log.navigateBack.length, 1);
});

// ---- Solo --------------------------------------------------------------------
test('solo: ten questions, a countdown, and a timeout counts as a wrong answer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { page, rt, store } = boot('pages/solo/solo.js', { state: { arenaBankId: 'junior' } });
  assert.equal(page.data.total, 10);
  const word = page.data.q.word.en;
  assert.equal(page.data.timeText, '8.0');

  t.mock.timers.tick(4000);
  assert.equal(page.data.timeText, '4.0');
  t.mock.timers.tick(4100);
  assert.equal(page.data.answered, true);
  assert.equal(page.data.mySteps, 0);
  assert.equal(page.missedWords[0].who, '超时');
  assert.deepEqual(store.getState().wrongWords, [word]);

  t.mock.timers.tick(700);
  assert.equal(page.data.round, 1);
  assert.equal(page.data.answered, false);
  page.onUnload();
  t.mock.timers.tick(10000);
  assert.equal(page.data.round, 1, 'timers are cleared when the page unloads');
  assert.deepEqual(rt.log.redirectTo, []);
});

test('solo: a correct pick moves the player forward; the match ends at ten steps', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { page, rt } = boot('pages/solo/solo.js');
  for (let i = 0; i < 10; i += 1) {
    assert.equal(page.data.round, i);
    page.onPick(tap({ idx: page.data.q.opts.findIndex((o) => o.isCorrect) }));
    assert.equal(page.data.answered, true);
    assert.equal(page.data.mySteps, i + 1);
    t.mock.timers.tick(700);
  }
  assert.deepEqual(rt.log.redirectTo, ['/pages/result/result']);
  const res = rt.app.globalData.lastResult;
  assert.equal(res.mode, 'solo');
  assert.equal(res.right, 10);
  assert.equal(res.won, true);
  assert.equal(res.coinsEarned, 100);
});

test('solo: the AI opponent advances at the chosen difficulty', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const runs = (diff) => {
    const { page } = boot('pages/solo/solo.js', { state: { aiDiff: diff } });
    const real = Math.random;
    Math.random = () => 0.6;
    try { page.onPick(tap({ idx: -1 })); } finally { Math.random = real; }
    return page.data.aiSteps;
  };
  assert.equal(runs('easy'), 0, '0.6 >= 0.55: the easy AI misses');
  assert.equal(runs('normal'), 1, '0.6 < 0.72: the normal AI scores');
  assert.equal(runs('hard'), 1, '0.6 < 0.88: the hard AI scores');
});

// ---- Match-3 -----------------------------------------------------------------
function pair(tiles) {
  for (let i = 0; i < tiles.length; i += 1) {
    const j = tiles.findIndex((b, k) => k !== i && b && tiles[i] && b.key === tiles[i].key);
    if (j > i) return [i, j];
  }
  throw new Error('no pair on the board');
}

test('match: a full board of pairs, and a match scores, clears and refills', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { page, store } = boot('pages/match/match.js', { state: { arenaBankId: 'senior' } });
  assert.equal(page.data.tiles.length, 24);
  assert.equal(page.data.tiles.filter(Boolean).length, 24);
  const [a, b] = pair(page.data.tiles);
  const key = page.data.tiles[a].key;

  page.tapTile(tap({ idx: a }));
  assert.equal(page.data.selectedIdx, a);
  page.tapTile(tap({ idx: b }));
  assert.equal(page.cleared, 1);
  assert.equal(page.data.score, 120);
  assert.equal(page.data.pct, Math.round((1 / 15) * 100));
  assert.equal(store.getState().wordMastery[key], 1);

  // After the pop animation the board must compact and refill. It currently does not:
  // match.js calls this.applyGravity, which the page does not define (index.html has one).
  t.mock.timers.tick(280);
  assert.equal(page.data.tiles.filter(Boolean).length, 24, 'the board is refilled');
  assert.equal(page.data.tiles.filter((x) => x && x.key === key).length, 0, 'the matched word is gone');
  assert.equal(page.busy, false);
  page.onUnload();
});

test('match: mismatched tiles reset the selection without penalty', () => {
  const { page } = boot('pages/match/match.js');
  const tiles = page.data.tiles;
  const a = tiles.findIndex((x) => x && x.type === 'en');
  const b = tiles.findIndex((x, i) => i !== a && x && x.key !== tiles[a].key);
  page.tapTile(tap({ idx: a }));
  page.tapTile(tap({ idx: b }));
  assert.equal(page.cleared, 0);
  assert.equal(page.data.selectedIdx, -1);
  assert.equal(page.data.score, 0);
});

test('match: the clock ends the round and boosters work', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const { page, rt, store } = boot('pages/match/match.js');
  assert.equal(page.data.timeText, '01:30');
  page.useBooster(tap({ kind: 'hint' }));
  assert.equal(page.data.tiles.filter((x) => x && x.hinted).length, 2);
  assert.equal(page.data.boosters.hint, 2);

  page.useBooster(tap({ kind: 'freeze' }));
  // Step one second at a time: a single tick(10000) would set the clock to its end value first.
  for (let i = 0; i < 9; i += 1) t.mock.timers.tick(1000);
  assert.equal(page.data.timeText, '01:30', 'the clock is frozen for ten seconds');
  assert.equal(page.data.frozen, true);
  t.mock.timers.tick(1000);
  assert.equal(page.data.timeText, '01:29', 'and runs again afterwards');
  t.mock.timers.tick(89000);
  assert.deepEqual(rt.log.redirectTo, ['/pages/result/result']);
  assert.equal(rt.app.globalData.lastResult.won, false);
  assert.equal(store.getState().coins, 25);
});

// ---- Wrong book / result / tab bar -------------------------------------------
test('wrong book: lists wrong words with their gloss, and "mastered" removes one', () => {
  const { page, store, rt } = boot('pages/wrongbook/wrongbook.js', { state: { wrongWords: ['apple', 'pear'] } });
  assert.deepEqual(page.data.words.map((w) => w.en), ['apple', 'pear']);
  page.markMastered(tap({ word: 'apple' }));
  assert.deepEqual(page.data.words.map((w) => w.en), ['pear']);
  const s = store.getState();
  assert.deepEqual(s.wrongWords, ['pear']);
  assert.equal(s.wordMastery.apple, 3);
  assert.equal(rt.log.toast.length, 1);
});

test('result: headline and share text follow the last result', () => {
  const win = boot('pages/result/result.js');
  win.rt.app.globalData.lastResult = { mode: 'pk', winner: 'p2', p1Pet: { name: '阿柴' }, p2Pet: { name: '喵博士' }, missedWords: [] };
  win.page.onLoad();
  assert.match(win.page.data.headline, /P2 喵博士/);
  assert.equal(win.page.data.won, true);
  assert.match(win.page.onShareAppMessage().title, /英语奇遇记/);
  win.page.playAgain();
  assert.deepEqual(win.rt.log.redirectTo, ['/pages/pk/pk']);

  const lose = boot('pages/result/result.js');
  lose.rt.app.globalData.lastResult = { mode: 'solo', won: false, missedWords: [] };
  lose.page.onLoad();
  assert.equal(lose.page.data.won, false);
  lose.page.playAgain();
  assert.deepEqual(lose.rt.log.redirectTo, ['/pages/solo/solo']);
  lose.page.goHome();
  assert.deepEqual(lose.rt.log.switchTab, ['/pages/index/index']);
});

test('tab bar: badge shows the wrong-word count and the mute button toggles', () => {
  const { page: bar, rt } = loadPage('custom-tab-bar/index.js');
  const store = require('../utils/store.js');
  store.updateState({ wrongWords: ['apple', 'pear', 'plum'] });
  bar.lifetimes.attached.call(bar);
  assert.equal(bar.data.wrongCount, 3);
  assert.equal(bar.data.muted, false);

  bar.toggleMute();
  assert.equal(bar.data.muted, true);
  assert.equal(rt.log.toast.length, 1);

  bar.switchTab(tap({ index: 1 }));
  assert.deepEqual(rt.log.switchTab, ['/pages/wrongbook/wrongbook']);
  bar.switchTab(tap({ index: 0 }));
  assert.equal(rt.log.switchTab.length, 1, 'tapping the current tab does nothing');
});

test('audio is requested for the word on the card', async () => {
  const { page, rt } = boot('pages/pk/pk.js');
  const word = page.data.p1.q.word.en;
  page.speakWord(tap({ word }));
  await settle();
  assert.ok(rt.log.played.some((src) => src.endsWith(`/${word}.mp3`)));
});
