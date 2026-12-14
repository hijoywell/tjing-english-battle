'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshRequire, createRuntime } = require('./helpers/mini.js');

const DAY = 24 * 60 * 60 * 1000;
const startOfDay = () => new Date(2026, 2, 1, 10, 0, 0).getTime();

function setup(t, opts) {
  t.mock.timers.enable({ apis: ['Date'] });
  t.mock.timers.setTime(startOfDay());
  const rt = createRuntime(opts);
  return { store: freshRequire('utils/store.js'), rt };
}

test('empty storage yields the defaults', (t) => {
  const { store } = setup(t);
  const s = store.getState();
  assert.equal(s.coins, 0);
  assert.equal(s.streak, 0);
  assert.equal(s.dailyLearned, 0);
  assert.equal(s.p1Pet, 'spark');
  assert.equal(s.arenaBankId, 'primary');
  assert.deepEqual(s.wrongWords, []);
  assert.deepEqual(s.wordMastery, {});
});

test('a correct answer raises mastery and the daily count; a wrong answer files the word', (t) => {
  const { store } = setup(t);
  store.recordWord('apple', true);
  let s = store.getState();
  assert.equal(s.wordMastery.apple, 1);
  assert.equal(s.dailyLearned, 1);

  store.recordWord('apple', false);
  s = store.getState();
  assert.equal(s.wordMastery.apple, 0);
  assert.deepEqual(s.wrongWords, ['apple']);
  assert.equal(s.dailyLearned, 1, 'a wrong answer is not counted as learned');
});

test('mastery is capped at 3 and a wrong word is cleared once answered right twice', (t) => {
  const { store } = setup(t);
  store.recordWord('pear', false);
  store.recordWord('pear', true);
  assert.deepEqual(store.getState().wrongWords, ['pear'], 'one correct answer is not enough');
  store.recordWord('pear', true);
  assert.deepEqual(store.getState().wrongWords, []);
  for (let i = 0; i < 5; i += 1) store.recordWord('pear', true);
  assert.equal(store.getState().wordMastery.pear, 3);
});

test('a slow correct answer goes to the wrong book without lowering mastery', (t) => {
  const { store } = setup(t);
  store.recordWord('plum', true, true);
  const s = store.getState();
  assert.equal(s.wordMastery.plum, 1);
  assert.deepEqual(s.wrongWords, ['plum']);
});

test('streak: +1 on consecutive days, back to 1 after a missed day, once per day', (t) => {
  const { store } = setup(t);
  store.recordWord('cat', true);
  assert.equal(store.getState().streak, 1);
  store.recordWord('dog', true);
  assert.equal(store.getState().streak, 1, 'same day must not count twice');

  t.mock.timers.setTime(startOfDay() + DAY);
  store.recordWord('cat', true);
  assert.equal(store.getState().streak, 2);

  t.mock.timers.setTime(startOfDay() + 3 * DAY);
  store.recordWord('cat', true);
  assert.equal(store.getState().streak, 1, 'a skipped day resets the streak');
});

test('the daily count rolls over at midnight', (t) => {
  const { store } = setup(t);
  store.recordWord('cat', true);
  store.recordWord('dog', true);
  assert.equal(store.getState().dailyLearned, 2);
  t.mock.timers.setTime(startOfDay() + DAY);
  assert.equal(store.getState().dailyLearned, 0);
  store.recordWord('cat', true);
  assert.equal(store.getState().dailyLearned, 1);
});

test('updateState merges into the saved state', (t) => {
  const { store } = setup(t);
  store.updateState({ coins: 80 });
  store.updateState({ p2Pet: 'rex' });
  const s = store.getState();
  assert.equal(s.coins, 80);
  assert.equal(s.p2Pet, 'rex');
  assert.equal(s.p1Pet, 'spark');
});

test('rank titles follow the number of mastered words', (t) => {
  const { store } = setup(t);
  const mastery = (n) => ({ wordMastery: Object.fromEntries(Array.from({ length: n }, (_, i) => [`w${i}`, 1])) });
  assert.equal(store.getRankTitle(mastery(0)), '元气词手');
  assert.equal(store.getRankTitle(mastery(24)), '元气词手');
  assert.equal(store.getRankTitle(mastery(25)), '黄金词匠');
  assert.equal(store.getRankTitle(mastery(80)), '铂金词匠');
  assert.equal(store.getRankTitle(mastery(200)), '钻石词王');
  assert.equal(store.getMasteredCount(mastery(12)), 12);
});

test('wrong-book pool: the wrong words, padded with basic words when too few', (t) => {
  const { store } = setup(t);
  const { WORDBANKS } = require('../utils/data.js'); // the instance store.js loaded
  store.updateState({ wrongWords: ['apple', 'pear'] });
  const padded = store.getWordsByBank('wrongbook');
  assert.equal(padded.length, 12);
  assert.deepEqual(padded.slice(0, 2).map((w) => w.en), ['apple', 'pear']);
  assert.ok(padded.every((w) => WORDBANKS[0].words.includes(w)));

  const many = WORDBANKS[0].words.slice(0, 6).map((w) => w.en);
  store.updateState({ wrongWords: many });
  assert.deepEqual(store.getWordsByBank('wrongbook').map((w) => w.en), many);
});

test('a broken storage backend falls back to defaults instead of throwing', (t) => {
  const { store, rt } = setup(t);
  rt.wx.getStorageSync = () => { throw new Error('storage unavailable'); };
  assert.equal(store.getState().coins, 0);
  rt.wx.setStorageSync = () => { throw new Error('quota exceeded'); };
  assert.doesNotThrow(() => store.updateState({ coins: 10 }));
});
