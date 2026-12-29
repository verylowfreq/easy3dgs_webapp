import test from 'node:test';
import assert from 'node:assert/strict';
import { readAdvice, buildPrompt } from '../docs/advice.js';
import { DEFAULTS } from '../docs/commands.js';
import { sharpness, motion } from '../docs/analyze.js';

const good = { preset: 'open', mask_people: false, skybox: true, quality: 'high', warnings: ['暗い'], retake_advice: 'ゆっくり' };

test('reads JSON wrapped in text and a code block', () => {
  const r = readAdvice('結果 {です}\n```json\n' + JSON.stringify(good, null, 1) + '\n```\n以上 }', 60);
  assert.deepEqual(r, { ok: true, state: { preset: 'open', quality: 'high', mask: false, skybox: true, fps: 60 }, ignored: [], warnings: ['暗い'], retake: 'ゆっくり' });
});

test('drops unknown values and keeps the preset defaults', () => {
  const r = readAdvice(JSON.stringify({ preset: 'street', mask_people: 'no', quality: 'ultra', skybox: 1, warnings: [1, 'a', {}], retake_advice: 5 }));
  assert.deepEqual(r.state, DEFAULTS.street);
  assert.deepEqual(r.ignored, ['mask_people', 'skybox', 'quality']);
  assert.deepEqual(r.warnings, ['a']);
  assert.equal(r.retake, '');
});

test('broken answers fall back to the default preset', () => {
  for (const s of ['', '{', '{"preset":"street"', 'null', '[]', '{"preset":"toString"}', '{"preset":["room"]}', '{'.repeat(3000)]) {
    const r = readAdvice(s);
    assert.equal(r.ok, false);
    assert.deepEqual(r.state, DEFAULTS.street);
  }
});

test('the prompt survives missing measurements', () => {
  assert.doesNotMatch(buildPrompt({ duration: 5, width: 1, height: 1, sharpMedian: NaN, motion: NaN }, 16), /NaN|undefined/);
});

test('measurements react to blur and to motion', () => {
  const w = 160, h = 90;
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const base = Float32Array.from({ length: w * h }, () => rnd() * 255);
  const at = (dx, dy) => Float32Array.from({ length: w * h }, (_, i) => base[((((i / w) | 0) + dy + h) % h) * w + ((i % w) + dx + w) % w]);
  const soft = Float32Array.from(base, (v, i) => (v + (base[i + 1] ?? v) + (base[i + w] ?? v)) / 3);
  assert.ok(sharpness(base, w, h) > 2 * sharpness(soft, w, h));
  const r = motion(base, at(8, 0), w, h);
  assert.ok(Math.abs(r.move - 8 / w) < 1e-6);
  assert.ok(r.spread < 0.01);
  assert.equal(motion(new Float32Array(w * h), new Float32Array(w * h), w, h), null);
});
