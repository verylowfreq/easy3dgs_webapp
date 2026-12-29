import { VERSION, DOWNLOAD_URL, trainNumbers } from './spirula-2026.12.15.js';
import { DEFAULTS, toHash, fromHash, commandList, commandText, batFile, batName } from './commands.js';
import { buildPrompt, measureLines, readAdvice, zipTexts } from './advice.js';
import { analyze } from './analyze.js';
import { makeZip } from './zip.js';

const $ = id => document.getElementById(id);

const PLACES = {
  room: { name: 'お部屋', about: '自室・室内',
    tips: ['部屋の中を向きながら、壁沿いにゆっくり 1 周する', '高さを変えて、もう 1 周する', '鏡や窓への映り込みに気をつける'],
    alt: 'お部屋を上から見た図。壁沿いに、高さを変えて2周する',
    draw: `<rect x="60" y="30" width="480" height="260" class="wall"/><rect x="74" y="44" width="452" height="232" class="floor"/>
      <rect x="230" y="125" width="140" height="70" rx="6" class="lit"/><text x="300" y="166" text-anchor="middle" class="onlit">テーブル</text>
      <path class="see" d="M300 245 L215 60 L385 60Z"/><rect class="path" x="115" y="78" width="370" height="167" rx="40"/>
      <circle class="cam" cx="300" cy="245" r="11"/><text x="320" y="268">ここから 1 周、高さを変えて 2 周目</text>` },
  street: { name: '路上ライブ', about: '壁・シャッター前',
    tips: ['壁から 3〜5m 離れて、左右に弧を描くように歩いて往復する', 'カメラは演者が立つ場所に向け続ける', '立ち止まって首だけ振らない'],
    alt: 'シャッターの前を上から見た図。3〜5メートル離れて、弧を描いて往復する',
    draw: `<rect y="70" width="600" height="250" class="floor"/><rect width="600" height="60" class="wall"/><rect x="170" y="44" width="260" height="22" class="lit"/>
      <text x="300" y="34" text-anchor="middle">シャッター</text><path class="see" d="M300 262 L180 66 L420 66Z"/>
      <circle cx="300" cy="104" r="15" class="lit"/><text x="324" y="110">立つ場所</text>
      <path class="path" d="M70 170 Q300 354 530 170"/><path class="path" d="M88 166 L68 167 L68 188 M512 166 L532 167 L532 188"/>
      <circle class="cam" cx="300" cy="262" r="11"/><path d="M250 74 V244" stroke="#fff" stroke-width="2" stroke-dasharray="5 6"/><text x="242" y="186" text-anchor="end">3〜5m</text><text x="300" y="302" text-anchor="middle">弧を描いて往復</text>` },
  open: { name: '街並み', about: '広場・広い屋外',
    tips: ['大きく 1 周して、最初の場所に戻る', '最後に、撮り始めの景色をもう一度写す', '空だけでなく、建物と地面も入れる'],
    alt: '広場を上から見た図。大きく1周して撮り始めの場所に戻る',
    draw: `<rect width="600" height="320" class="floor"/><path class="wall" d="M0 0H170V46H0ZM190 0H400V38H190ZM420 0H600V50H420ZM0 70H46V210H0ZM552 74H600V240H552ZM0 282H200V320H0ZM400 282H600V320H400Z"/>
      <circle cx="300" cy="150" r="34" class="lit"/><text x="300" y="155" text-anchor="middle" class="onlit">広場</text>
      <path class="see" d="M300 252 L196 40 L404 40Z"/><ellipse class="path" cx="300" cy="158" rx="212" ry="94"/>
      <circle class="cam" cx="300" cy="252" r="11"/><text x="300" y="288" text-anchor="middle">始点に戻って閉じる</text>` },
};
const QUALITY = { fast: ['はやい', 'まず試す'], balanced: ['ふつう', 'おすすめ'], high: ['きれい', '長く待てるとき'] };

let state = fromHash(location.hash);
let sheets = [], pack = null;
let running = null;

function radios(host, name, items, onPick) {
  host.innerHTML = Object.entries(items).map(([id, [label, about]]) =>
    `<label><input type="radio" name="${name}" value="${id}"><span>${label}<small>${about}</small></span></label>`).join('');
  host.addEventListener('change', e => onPick(e.target.value));
}

function render() {
  const place = PLACES[state.preset], n = trainNumbers(state);
  document.querySelector(`[name=preset][value=${state.preset}]`).checked = true;
  document.querySelector(`[name=quality][value=${state.quality}]`).checked = true;
  $('guide').innerHTML = `<svg viewBox="0 0 600 320" role="img" aria-label="${place.alt}">${place.draw}</svg><ul>${place.tips.map(t => `<li>${t}</li>`).join('')}</ul>`;
  $('mask').checked = state.mask;
  $('skybox').checked = state.skybox;
  $('fps').value = state.fps;
  $('maskNote').hidden = state.mask;
  $('skyNote').hidden = !state.skybox;
  $('summary').textContent = `${place.name}・${QUALITY[state.quality][0]}・人と車を${state.mask ? '隠す' : '隠さない'}（学習 ${n.steps.toLocaleString('en-US')} ステップ）`;
  history.replaceState(null, '', '#' + toHash(state));
  renderSteps();
}

function renderSteps() {
  const steps = commandList(state, $('exePath').value, $('videoPath').value);
  $('allCommands').textContent = commandText(steps);
  $('steps').replaceChildren(...steps.map(step => {
    const li = document.createElement('li');
    const h = document.createElement('h3'), about = document.createElement('small'), pre = document.createElement('pre'), copy = document.createElement('button');
    h.textContent = step.title; about.textContent = step.about; pre.textContent = step.command;
    copy.className = 'button plain copy'; copy.textContent = 'コピー';
    copy.onclick = () => copyText(step.command);
    li.append(h, about, pre, copy);
    return li;
  }));
}

function change(part) { state = { ...state, ...part }; render(); }

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2600);
}

async function copyText(text, message = 'コピーしました') {
  try { await navigator.clipboard.writeText(text); toast(message); return true; }
  catch { toast('コピーできませんでした。文字を選んでコピーしてください'); return false; }
}

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// ---- choices
radios($('presets'), 'preset', Object.fromEntries(Object.entries(PLACES).map(([k, v]) => [k, [v.name, v.about]])),
  p => change({ ...DEFAULTS[p], quality: state.quality, fps: state.fps }));
radios($('qualities'), 'quality', QUALITY, quality => change({ quality }));
$('mask').onchange = e => change({ mask: e.target.checked });
$('skybox').onchange = e => change({ skybox: e.target.checked });
$('fps').onchange = e => change({ fps: Number(e.target.value) });
$('exePath').oninput = $('videoPath').oninput = renderSteps;
addEventListener('hashchange', () => { state = fromHash(location.hash); render(); });

// ---- the consultation pack
$('video').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  running?.abort();
  const mine = running = new AbortController();
  $('videoError').hidden = $('pack').hidden = true;
  $('work').hidden = false;
  $('progress').value = 0;
  $('workText').textContent = '動画を開いています';
  try {
    const result = await analyze(file, p => {
      if (mine !== running) return;
      $('progress').value = p;
      $('workText').textContent = `コマを取り出しています（${Math.round(p * 100)}%）`;
    }, mine.signal);
    if (mine !== running) return;
    sheets = result.sheets.map((b, i) => new File([b], `frames_${i + 1}.jpg`, { type: 'image/jpeg' }));
    $('sheets').querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src));
    $('sheets').replaceChildren(...sheets.map((f, i) => Object.assign(new Image(), { src: URL.createObjectURL(f), alt: `動画のコマ ${i + 1} 枚目` })));
    $('metrics').replaceChildren(...measureLines(result.metrics).map(t => Object.assign(document.createElement('li'), { textContent: t })));
    pack = result;
    $('prompt').value = buildPrompt(result.metrics, result.frames);
    $('pack').hidden = false;
  } catch (error) {
    if (mine !== running) return;
    console.error(error);
    $('videoError').textContent = 'このブラウザーでは動画を読めませんでした。iPhone の「高効率」などの形式だと起こります。別のブラウザーで試すか、上で場所と仕上がりを選んでそのまま進んでください。';
    $('videoError').hidden = false;
  } finally {
    if (mine === running) $('work').hidden = true;
  }
};
$('copyPrompt').onclick = () => copyText($('prompt').value, '質問をコピーしました');
$('saveSheets').onclick = () => sheets.forEach((f, i) => setTimeout(() => save(f, f.name), i * 400));
// sharing files works well from phones; on a PC the ZIP takes its place
const touch = matchMedia('(pointer: coarse)').matches;
$('share').hidden = $('shareHint').hidden = !touch;
$('saveZip').classList.toggle('plain', touch);
$('saveZip').onclick = async () => {
  const images = await Promise.all(sheets.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  const zip = makeZip([...zipTexts(pack.metrics, pack.frames, images.map(i => i.name)), ...images]);
  save(new Blob([zip], { type: 'application/zip' }), '3dgs_ai_consult.zip');
  toast('ZIP を保存しました。AI のチャットに送ってください');
};
$('share').onclick = async () => {
  const data = { files: sheets, text: $('prompt').value };
  if (!navigator.canShare?.(data)) { toast('このブラウザーは画像の共有に対応していません。保存とコピーを使ってください'); return; }
  copyText($('prompt').value, '質問もコピーしました'); // not awaited: the share sheet needs this same tap
  try { await navigator.share(data); }
  catch (error) { if (error.name !== 'AbortError') toast('共有できませんでした。保存とコピーを使ってください'); }
};

$('apply').onclick = () => {
  const answer = $('answer').value;
  if (!answer.trim()) { toast('AI の答えを貼ってください'); return; }
  const r = readAdvice(answer, state.fps);
  state = r.state;
  render();
  const box = document.createElement('div');
  box.className = 'note';
  const add = (tag, textContent) => box.append(Object.assign(document.createElement(tag), { textContent }));
  if (r.ok) {
    add('p', `「${PLACES[state.preset].name}・${QUALITY[state.quality][0]}」に設定しました。`);
    if (r.ignored.length) add('p', `読めない値があったので、場所ごとの既定にしました: ${r.ignored.join(', ')}`);
    if (r.warnings.length) {
      add('b', '気になる点');
      const ul = document.createElement('ul');
      ul.append(...r.warnings.map(w => Object.assign(document.createElement('li'), { textContent: w })));
      box.append(ul);
    }
    if (r.retake) { add('b', '撮り直すなら'); add('p', r.retake); }
  } else add('p', '答えから設定を読み取れなかったので、既定の「路上ライブ」に戻しました。JSON の部分をまるごと貼っているか確かめてください。');
  $('advice').replaceChildren(box);
};

// ---- taking it to the PC
$('version').textContent = `v${VERSION}`;
$('download').href = DOWNLOAD_URL;
$('sendLink').onclick = async () => {
  const data = { title: 'かんたん3DGS', url: location.href };
  if (!navigator.share) { copyText(location.href, 'リンクをコピーしました'); return; }
  try { await navigator.share(data); }
  catch (error) { if (error.name !== 'AbortError') copyText(location.href, 'リンクをコピーしました'); }
};
$('copyAll').onclick = () => copyText($('allCommands').textContent, 'コマンドをまとめてコピーしました');
$('saveBat').onclick = () => {
  save(new Blob([batFile(state, $('exePath').value)], { type: 'application/octet-stream' }), batName(state));
  toast('.bat を保存しました');
};

render();
