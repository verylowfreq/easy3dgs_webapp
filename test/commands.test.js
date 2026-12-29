import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, PRESETS, QUALITIES, toHash, fromHash, commandList, commandText, batFile } from '../docs/commands.js';

const all = PRESETS.flatMap(p => QUALITIES.map(q => ({ ...DEFAULTS[p], quality: q })));

test('settings survive the link, and junk falls back to the default', () => {
  for (const s of all) for (const mask of [true, false]) assert.deepEqual(fromHash('#' + toHash({ ...s, mask, fps: 60 })), { ...s, mask, fps: 60 });
  assert.deepEqual(fromHash(''), DEFAULTS.street);
  assert.deepEqual(fromHash('#p=__proto__&q=<x>&m=9&f=1e9'), DEFAULTS.street);
});

test('paths with Japanese, spaces and quotes stay one PowerShell argument', () => {
  const [first] = commandList(DEFAULTS.room, '"C:\\my apps\\spirula.exe"', "C:\\動画 素材\\it's $(calc).mov");
  assert.ok(first.command.startsWith("& 'C:\\my apps\\spirula.exe' "));
  assert.ok(first.command.includes("'C:\\動画 素材\\it''s $(calc).mov'"));
});

test('masking and skybox follow the switches', () => {
  const text = s => commandList(s, '', '').map(c => c.command).join('\n');
  assert.match(text(DEFAULTS.street), /spirula-masks-small/);
  assert.doesNotMatch(text(DEFAULTS.room), /spirula-masks-small|skybox/);
  assert.match(text(DEFAULTS.open), /--background-mode skybox/);
});

test('training always exits and never downloads the LPIPS weights', () => {
  for (const s of all) assert.match(commandList(s, '', '').map(c => c.command).join('\n'), /--disable-viewer 1 --eval-lpips 0/);
});

test('the bat file is CRLF only, and every goto and call has its label', () => {
  for (const s of all) {
    const bat = batFile(s);
    assert.equal(bat.replace(/\r\n/g, '').search(/[\r\n]/), -1);
    const labels = new Set([...bat.matchAll(/^:(\w+)/gm)].map(m => m[1]));
    for (const m of bat.matchAll(/(?:goto|call) :(\w+)/g)) assert.ok(labels.has(m[1]), m[1]);
    assert.doesNotMatch(bat, /undefined|NaN|\[object/);
  }
});

test('text typed as the exe path cannot add lines or variables to the bat file', () => {
  const bat = batFile(DEFAULTS.room, 'C:\\100%PATH%\\a.exe"\r\ndel x');
  assert.ok(bat.includes('set "SPIRULA=C:\\100%%PATH%%\\a.exedel x"'));
});

test("the sky is converted only when it is made", () => {
  assert.match(batFile(DEFAULTS.open), /sky\.png/);
  assert.doesNotMatch(batFile(DEFAULTS.street), /sky\.png/);
  const last = commandList(DEFAULTS.open, "", "C:\\it's.mov").at(-1).command;
  assert.ok(last.includes("'C:\\it''s_3dgs\\sky.png'"), last);
});

test('the combined text holds every command in order', () => {
  for (const s of all) {
    const steps = commandList(s, '', ''), text = commandText(steps);
    let at = -1;
    for (const { command } of steps) { const i = text.indexOf(command); assert.ok(i > at); at = i; }
  }
});
