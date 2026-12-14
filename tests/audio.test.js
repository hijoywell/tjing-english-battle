'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshRequire, createRuntime, settle } = require('./helpers/mini.js');

function setup(opts) {
  const rt = createRuntime(opts);
  return { audio: freshRequire('utils/audio.js'), rt };
}

test('a mapped word loads its subpackage and plays the right file, whatever the casing', async () => {
  const { audio, rt } = setup();
  const AUDIO_MAP = freshRequire('utils/audio_map.js');
  const pkg = AUDIO_MAP.apple;
  audio.speak(' Apple ');
  await settle();
  assert.deepEqual(rt.log.loadSubpackage, [pkg]);
  assert.deepEqual(rt.log.played, [`/subpackages/${pkg}/apple.mp3`]);
});

test('a subpackage is requested from the platform only once', async () => {
  const { audio, rt } = setup();
  const pkg = freshRequire('utils/audio_map.js').apple;
  await Promise.all([audio.loadAudioPackage(pkg), audio.loadAudioPackage(pkg), audio.loadAudioPackage(pkg)]);
  audio.loadAudioPackage(pkg);
  assert.deepEqual(rt.log.loadSubpackage, [pkg]);
  assert.equal(await audio.loadAudioPackage('no-such-package'), false);
});

test('a word with no audio entry plays nothing and creates no audio context', async () => {
  const { audio, rt } = setup();
  audio.speak('notaword');
  audio.speak('ice-cream');
  audio.speak('');
  audio.speak(null);
  await settle();
  assert.deepEqual(rt.log.loadSubpackage, []);
  assert.deepEqual(rt.log.played, []);
  assert.equal(rt.contexts.length, 0);
});

test('a failed subpackage download degrades silently', async () => {
  const { audio, rt } = setup({ loadSubpackageFails: true });
  assert.doesNotThrow(() => audio.speak('apple'));
  await settle();
  assert.deepEqual(rt.log.played, []);
  assert.equal(rt.contexts.length, 0);
});

test('mute stops playback and blocks new sounds until unmuted', async () => {
  const { audio, rt } = setup();
  assert.equal(audio.isMuted(), false);
  audio.speak('apple');
  await settle();
  assert.equal(rt.log.played.length, 1);

  const stoppedBefore = rt.contexts[0].stopped;
  assert.equal(audio.toggleMute(), true);
  assert.equal(audio.isMuted(), true);
  assert.equal(rt.contexts[0].stopped, stoppedBefore + 1, 'muting stops what is playing');
  audio.speak('apple');
  audio.playSfx('click');
  await settle();
  assert.equal(rt.log.played.length, 1, 'nothing plays while muted');

  assert.equal(audio.toggleMute(), false);
  audio.playSfx('click');
  await settle();
  assert.equal(rt.log.played.length, 2);
});

test('sound effects use the built-in files; an unknown kind is ignored', async () => {
  const { audio, rt } = setup();
  audio.playSfx('correct');
  audio.playSfx('nope');
  await settle();
  assert.deepEqual(rt.log.played, ['/assets/sfx/correct.mp3']);
  assert.deepEqual(rt.log.loadSubpackage, [], 'sound effects never need a subpackage');
});

test('vibration failures are swallowed', () => {
  const { audio, rt } = setup();
  rt.wx.vibrateShort = () => { throw new Error('unsupported'); };
  assert.doesNotThrow(() => audio.vibrate('heavy'));
});
