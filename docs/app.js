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
      <path class="see" d="M300 245 L215 60 L385 60Z"/><path class="path" data-route="main" d="M300 245H155Q115 245 115 205V118Q115 78 155 78H445Q485 78 485 118V205Q485 245 445 245Z"/>
      <circle class="cam" cx="300" cy="245" r="11"/><text x="320" y="268">ここから 1 周、高さを変えて 2 周目</text>` },
  street: { name: '路上ライブ', about: '壁・シャッター前',
    tips: ['壁から 3〜5m ほど離れ、弧を描いて歩く', '帰りは壁から少し離れ、カメラは演者が立つ場所に向け続ける'],
    alt: 'シャッター前の平面図。弧を描いて歩き、帰りは壁から少し離れる',
    draw: `<rect y="70" width="600" height="250" class="floor"/><rect width="600" height="60" class="wall"/><rect x="170" y="44" width="260" height="22" class="lit"/>
      <text x="300" y="34" text-anchor="middle">シャッター</text><path class="see" d="M99 153 L135 65 L315 89Z"/>
      <circle cx="300" cy="104" r="15" class="lit"/><text x="324" y="110">立つ場所</text>
      <path class="path" data-route="main" d="M99 153 Q300 310 501 153"/><path class="path route-extra" data-route="extra" d="M501 153 C480 238 267 359 80 183"/>
      <circle class="cam" cx="99" cy="153" r="11"/><text x="300" y="302" text-anchor="middle">水色の線を通って戻る</text>` },
  open: { name: '街並み', about: '広場・広い屋外',
    tips: ['建物と地面を入れながら大きく 1 周する', '出発地点で撮り始めの景色をもう一度写す', '余裕があれば広場を斜めに横切る'],
    alt: '広場の平面図。外周を1周したあと、水色のルートで広場を斜めに横切る',
    draw: `<rect width="600" height="320" class="floor"/><path class="wall" d="M0 0H170V46H0ZM190 0H400V38H190ZM420 0H600V50H420ZM0 70H46V210H0ZM552 74H600V240H552ZM0 282H200V320H0ZM400 282H600V320H400Z"/>
      <circle cx="300" cy="150" r="34" class="lit"/><text x="300" y="155" text-anchor="middle" class="onlit">広場</text>
      <path class="see" d="M300 252 L196 40 L404 40Z"/><path class="path" data-route="main" d="M300 252 A212 94 0 1 1 300 64 A212 94 0 1 1 300 252"/><path class="path route-extra" data-route="extra" d="M300 252 L474 134"/>
      <circle class="cam" cx="300" cy="252" r="11"/><text x="300" y="288" text-anchor="middle">出発地点に戻ってから横切る</text>` },
};
const QUALITY = { fast: ['はやい', 'まず試す'], balanced: ['ふつう', 'おすすめ'], high: ['きれい', '長く待てるとき'] };

let state = fromHash(location.hash);
let sheets = [], pack = null;
let running = null;
let guidePreset, guideVideo;
let routeFrame = null;

const ROUTE_STAGES = {
  room: [
    ['main', 3500, '1周目'],
    ['main', 3500, '高さを変えて2周目'],
  ],
  street: [
    ['main', 3200, '行き：演者が立つ場所を向いて進む'],
    ['extra', 3200, '帰り：壁から少し離れる'],
  ],
  open: [
    ['main', 4200, '外周を1周する'],
    ['main', 850, '出発地点で撮り始めの景色を写す', true],
    ['extra', 2400, '余裕があれば広場を横切る'],
  ],
};
const ROUTE_TARGETS = { room: [300, 145], street: [300, 104], open: [300, 150] };

function stopGuideRoute() {
  if (routeFrame !== null) cancelAnimationFrame(routeFrame);
  routeFrame = null;
  $('guide').querySelector('.route-camera')?.remove();
  $('guide').querySelector('svg')?.classList.remove('route-playing');
  $('guideRoute').textContent = 'ルートを再生';
  $('guideRouteStage').textContent = '';
}

function playGuideRoute() {
  const svg = $('guide').querySelector('svg');
  const button = $('guideRoute'), stageText = $('guideRouteStage');
  const stages = ROUTE_STAGES[guidePreset].map(([route, duration, label, hold]) => {
    const path = svg.querySelector(`[data-route="${route}"]`);
    return { path, length: path.getTotalLength(), duration, label, hold };
  });
  const [targetX, targetY] = ROUTE_TARGETS[guidePreset];
  const svgNS = svg.namespaceURI;
  const camera = document.createElementNS(svgNS, 'g');
  const angle = document.createElementNS(svgNS, 'path');
  const marker = document.createElementNS(svgNS, 'circle');
  camera.setAttribute('class', 'route-camera');
  camera.setAttribute('aria-hidden', 'true');
  angle.setAttribute('class', 'see');
  marker.setAttribute('class', 'route-marker');
  marker.setAttribute('r', '12');
  camera.append(angle, marker);
  svg.classList.add('route-playing');
  svg.append(camera);
  button.textContent = 'ルートを停止';
  let index = 0;
  let started;

  function draw(now) {
    started ??= now;
    let stage = stages[index];
    while (now - started >= stage.duration && index < stages.length - 1) {
      started += stage.duration;
      stage = stages[++index];
    }
    const progress = Math.min((now - started) / stage.duration, 1);
    const point = stage.path.getPointAtLength(stage.length * (stage.hold ? 1 : progress));
    const dx = targetX - point.x, dy = targetY - point.y;
    const heading = Math.atan2(dy, dx) * 180 / Math.PI;
    const reach = Math.max(55, Math.hypot(dx, dy) + 10);
    const halfWidth = reach * 0.52;
    camera.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${heading})`);
    angle.setAttribute('d', `M0 0 L${reach} ${-halfWidth} L${reach} ${halfWidth}Z`);
    if (stageText.textContent !== stage.label) stageText.textContent = stage.label;
    if (progress === 1) {
      routeFrame = null;
      button.textContent = 'ルートをもう一度再生';
      return;
    }
    routeFrame = requestAnimationFrame(draw);
  }

  draw(performance.now());
}

function clearGuideVideo() {
  if (guideVideo) {
    const video = guideVideo;
    guideVideo = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
  $('guidePlay').hidden = false;
  $('guideStatus').textContent = '';
}

function playGuide() {
  const button = $('guidePlay'), status = $('guideStatus');
  const video = document.createElement('video');
  guideVideo = video;
  video.controls = true;
  video.playsInline = true;
  video.preload = 'none';
  video.tabIndex = 0;
  video.setAttribute('aria-label', `${PLACES[guidePreset].name}の撮影ガイド`);
  const failed = () => {
    if (guideVideo !== video) return;
    const restoreFocus = document.activeElement === video;
    clearGuideVideo();
    status.textContent = '動画を再生できませんでした。再生ボタンで再試行できます。';
    if (restoreFocus) button.focus();
  };
  video.addEventListener('error', failed, { once: true });
  video.addEventListener('playing', () => {
    if (guideVideo === video) status.textContent = '';
  }, { once: true });
  const moveFocus = document.activeElement === button;
  button.hidden = true;
  status.before(video);
  status.textContent = '撮影ガイドを読み込んでいます';
  video.src = `shooting-guides/${guidePreset}.mp4`;
  video.play().catch(error => {
    if (guideVideo !== video) return;
    if (error.name === 'NotAllowedError') {
      status.textContent = '動画プレーヤーの再生ボタンを押してください。';
    } else {
      failed();
    }
  });
  if (moveFocus) video.focus();
}

function radios(host, name, items, onPick) {
  host.innerHTML = Object.entries(items).map(([id, [label, about]]) =>
    `<label><input type="radio" name="${name}" value="${id}"><span>${label}<small>${about}</small></span></label>`).join('');
  host.addEventListener('change', e => onPick(e.target.value));
}

function render() {
  const place = PLACES[state.preset], n = trainNumbers(state);
  document.querySelector(`[name=preset][value=${state.preset}]`).checked = true;
  document.querySelector(`[name=quality][value=${state.quality}]`).checked = true;
  if (guidePreset !== state.preset) {
    stopGuideRoute();
    guidePreset = state.preset;
    clearGuideVideo();
    $('guide').innerHTML = `<svg viewBox="0 0 600 320" role="img" aria-label="${place.alt}">${place.draw}</svg><ul>${place.tips.map(t => `<li>${t}</li>`).join('')}</ul>`;
    $('guidePlay').textContent = `${place.name}の撮影ガイドを再生（24秒）`;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) playGuideRoute();
  }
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
$('guidePlay').onclick = playGuide;
$('guideRoute').onclick = () => {
  const wasPlaying = routeFrame !== null;
  stopGuideRoute();
  if (!wasPlaying) playGuideRoute();
};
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
