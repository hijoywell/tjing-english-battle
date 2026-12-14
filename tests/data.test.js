'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, freshRequire } = require('./helpers/mini.js');

test('word banks: five stages, every word complete, unique inside its bank', () => {
  const { WORDBANKS, TOTAL_WORDS, allWords } = freshRequire('utils/data.js');
  assert.deepEqual(WORDBANKS.map((b) => b.id), ['primary', 'junior', 'senior', 'cet4', 'cet6']);
  for (const wb of WORDBANKS) {
    assert.ok(wb.words.length > 0, `${wb.id} is empty`);
    const seen = new Set();
    for (const w of wb.words) {
      assert.match(w.en, /^[a-z]+$/);
      assert.match(w.ph, /^\/.+\/$/, `${w.en} has no phonetic`);
      assert.ok(w.zh, `${w.en} has no gloss`);
      assert.ok(!seen.has(w.en), `${w.en} twice in ${wb.id}`);
      seen.add(w.en);
    }
  }
  assert.equal(TOTAL_WORDS, allWords().length);
  assert.equal(TOTAL_WORDS, new Set(allWords().map((w) => w.en)).size);
});

test('picture words: every category word has a picture file and a gloss', () => {
  const { PRIMARY_CATEGORIES, getPrimaryCategoryWords, findWord } = freshRequire('utils/data.js');
  assert.ok(PRIMARY_CATEGORIES.length >= 1);
  for (const cat of PRIMARY_CATEGORIES) {
    const words = getPrimaryCategoryWords(cat.id);
    assert.equal(words.length, cat.words.length);
    for (const w of words) {
      assert.ok(w.zh, `${w.en} has no gloss`);
      assert.equal(w.pic, `/subpackages/pics/${w.en}.png`);
      assert.ok(fs.existsSync(path.join(ROOT, w.pic.slice(1))), `${w.pic} is missing`);
      assert.ok(findWord(w.en), `${w.en} is not in the word index`);
    }
  }
  assert.equal(getPrimaryCategoryWords('no-such-category'), null);
});

test('findWord / getBankSlice / getPet', () => {
  const { WORDBANKS, PETS, findWord, getBankSlice, getPet } = freshRequire('utils/data.js');
  assert.equal(findWord('apple').en, 'apple');
  assert.equal(findWord('notaword'), null);
  assert.equal(getBankSlice('cet6'), WORDBANKS[4].words);
  assert.equal(getBankSlice('nope'), WORDBANKS[0].words);
  assert.equal(getPet('luna').name, PETS[1].name);
  assert.equal(getPet('nope'), PETS[0]);
});

test('shuffle returns a permutation and leaves the input untouched', () => {
  const { shuffle } = freshRequire('utils/data.js');
  const src = Array.from({ length: 200 }, (_, i) => i);
  const out = shuffle(src);
  assert.deepEqual(src, Array.from({ length: 200 }, (_, i) => i));
  assert.deepEqual(out.slice().sort((a, b) => a - b), src);
  assert.notDeepEqual(out, src, 'a 200-element shuffle should not be the identity');
});
