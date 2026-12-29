// Turns the settings into a command list (PowerShell) and a drag-and-drop .bat file. No DOM here.
import * as S from './spirula-2026.12.15.js';

export const DEFAULTS = {
  room:   { preset: 'room',   quality: 'balanced', mask: false, skybox: false, fps: 30 },
  street: { preset: 'street', quality: 'balanced', mask: true,  skybox: false, fps: 30 },
  open:   { preset: 'open',   quality: 'balanced', mask: true,  skybox: true,  fps: 30 },
};
export const PRESETS = Object.keys(DEFAULTS);
export const QUALITIES = ['fast', 'balanced', 'high'];
export const FPS = [30, 60];

export const RETAKE = {
  room: ['壁に沿って、ゆっくり横に歩きながら撮る', '部屋の真ん中で回るだけの撮り方は避ける', '照明をつけて、高さを変えてもう 1 周する'],
  street: ['壁から 3〜5m 離れ、左右に弧を描いて往復する', '立ち止まって首を振るだけの撮り方は避ける', '無地の壁だけにせず、看板や地面も画面に入れる'],
  open: ['大きく 1 周して、最初の場所を最後にもう一度写す', '向きは急に変えず、歩きながら少しずつ変える', '空ばかりにならないよう、建物と地面を入れる'],
};

export function toHash(s) {
  return new URLSearchParams({ p: s.preset, q: s.quality, m: s.mask ? 1 : 0, s: s.skybox ? 1 : 0, f: s.fps }).toString();
}

export function fromHash(hash) {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const s = { ...DEFAULTS[PRESETS.includes(q.get('p')) ? q.get('p') : 'street'] };
  if (QUALITIES.includes(q.get('q'))) s.quality = q.get('q');
  if (/^[01]$/.test(q.get('m') ?? '')) s.mask = q.get('m') === '1';
  if (/^[01]$/.test(q.get('s') ?? '')) s.skybox = q.get('s') === '1';
  if (FPS.includes(Number(q.get('f')))) s.fps = Number(q.get('f'));
  return s;
}

const clean = path => path.trim().replace(/^"(.*)"$/, '$1').replace(/[\r\n"]/g, '');

const psArg = a => (/^[A-Za-z0-9._\-]+$/.test(a) ? a : `'${a.replace(/['\u2018\u2019]/g, m => m + m)}'`);

// WebP to PNG with what Windows ships. `from` and `to` are PowerShell expressions.
const skyToPng = (from, to) => "$ErrorActionPreference='Stop'; Add-Type -AssemblyName PresentationCore; " +
  `$r=[IO.File]::OpenRead(${from}); $f=[Windows.Media.Imaging.BitmapFrame]::Create($r,'PreservePixelFormat','OnLoad'); $r.Close(); ` +
  `$e=New-Object Windows.Media.Imaging.PngBitmapEncoder; $e.Frames.Add($f); $w=[IO.File]::Create(${to}); $e.Save($w); $w.Close()`;

/** The steps one by one, for PowerShell. */
export function commandList(state, exePath, videoPath) {
  const exe = clean(exePath) || 'spirula.exe';
  const video = clean(videoPath) || 'C:\\動画\\movie.mov';
  const out = video.replace(/\.[^.\\/]+$/, '') + '_3dgs';
  const ws = `${out}\\work`;
  const line = args => `& ${psArg(exe)} ${args.map(psArg).join(' ')}`;
  const n = S.trainNumbers(state);
  const steps = [
    state.mask
      ? ['写真を取り出し、人と車を隠す', 'ブレの少ないコマを選ぶ。初回だけ、マスク用のモデル（約50MB）を自動でダウンロードする', S.extractArgs(state, video, ws, S.frameSkip(state))]
      : ['写真を取り出す', '動画から、ブレの少ないコマを選んで保存する', S.extractArgs(state, video, ws, S.frameSkip(state))],
    ['カメラの位置を調べる', 'どこから撮ったかを写真どうしで照らし合わせる', S.sfmArgs(state, ws)],
    ['3DGS を学習する', `${n.steps.toLocaleString('en-US')} ステップ、最大 ${n.cap.toLocaleString('en-US')} 個。いちばん時間がかかる`, S.trainArgs(state, ws, out)],
    ['SPZ に書き出す', '小さくて配りやすい形式', S.exportArgs(out, `${out}\\scene.spz`)],
    ['PLY に書き出す', 'ほかのソフトで編集しやすい形式', S.exportArgs(out, `${out}\\scene.ply`)],
  ];
  const list = steps.map(([title, about, args]) => ({ title, about, command: line(args) }));
  if (state.skybox) {
    const quoted = p => `'${p.replace(/['\u2018\u2019]/g, m => m + m)}'`;
    list.push({ title: '空を PNG にする', about: '360° の背景画像として使える', command: skyToPng(quoted(S.skyFile(out)), quoted(`${out}\\sky.png`)) });
  }
  return list;
}

/** The same steps as one block of text, each under a comment line. */
export const commandText = steps => steps.map((s, i) => `# ${i + 1}. ${s.title}\n${s.command}`).join('\n\n');

// Inside a .bat, % starts a variable. Our own variables are written as %NAME%, so only literal text is escaped.
const batText = t => t.replace(/%/g, '%%');
const batArg = a => (/^[A-Za-z0-9._\-]+$/.test(a) ? a : `"${a}"`);

/** A .bat that takes a video by drag and drop and runs every step, with one denser retry when the cameras can't be found. */
export function batFile(state, exePath = '') {
  const run = args => `"%SPIRULA%" ${args.map(batArg).join(' ')}`;
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal EnableExtensions DisableDelayedExpansion',
    `rem Settings: ${toHash(state).replace(/&/g, ' ')} / Spirula Studio v${S.VERSION}`,
    `title 3DGS (${state.preset} / ${state.quality})`,
    '',
    'set "VIDEO=%~1"',
    'if not defined VIDEO (',
    '  echo 動画ファイルを、この .bat のアイコンの上にドラッグ＆ドロップしてください。',
    '  goto :end',
    ')',
    'if not exist "%VIDEO%" (',
    '  echo 動画が見つかりません。',
    '  goto :end',
    ')',
    '',
    `set "SPIRULA=${batText(clean(exePath))}"`,
    'if defined SPIRULA if exist "%SPIRULA%" goto :found',
    'set "SPIRULA=%~dp0spirula.exe"',
    'if exist "%SPIRULA%" goto :found',
    'set "SPIRULA="',
    'for %%I in (spirula.exe) do set "SPIRULA=%%~$PATH:I"',
    'if defined SPIRULA goto :found',
    'echo spirula.exe が見つかりません。spirula.exe をこの画面にドラッグして Enter を押してください。',
    'set /p "SPIRULA=> "',
    'if defined SPIRULA set "SPIRULA=%SPIRULA:"=%"',
    'if not defined SPIRULA goto :end',
    'if not exist "%SPIRULA%" (',
    '  echo spirula.exe が見つかりません。',
    '  goto :end',
    ')',
    ':found',
    '',
    'rem A new output folder next to the video; an earlier result is never overwritten',
    'set "OUT=%~dpn1_3dgs"',
    'set N=1',
    ':name',
    'if not exist "%OUT%" goto :named',
    'set /a N+=1',
    'set "OUT=%~dpn1_3dgs_%N%"',
    'goto :name',
    ':named',
    'mkdir "%OUT%"',
    'if not exist "%OUT%" (',
    '  echo 出力フォルダーを作れません。動画を別の場所に移して、もう一度試してください。',
    '  goto :end',
    ')',
    'echo 出力先: "%OUT%"',
    '',
    'set "WS=%OUT%\\work"',
    `call :cameras ${S.frameSkip(state)}`,
    'if "%RC%"=="0" goto :train',
    'if "%RC%"=="stop" goto :failed',
    `if not "%RC%"=="${S.SFM_EXIT.failed}" if not "%RC%"=="${S.SFM_EXIT.partial}" goto :failed`,
    'set "FIRST=%RC%"',
    'echo.',
    'echo カメラの位置が十分に見つかりませんでした。写真を増やして、もう一度だけ試します。',
    'set "WS=%OUT%\\work2"',
    `call :cameras ${S.frameSkip(state, true)}`,
    'if "%RC%"=="0" goto :train',
    `if "%RC%"=="${S.SFM_EXIT.partial}" goto :partial`,
    'if "%RC%"=="stop" goto :failed',
    `if not "%FIRST%"=="${S.SFM_EXIT.partial}" goto :retake`,
    'set "WS=%OUT%\\work"',
    ':partial',
    'echo 一部の写真しか使えませんでした。このまま続けますが、欠けやゆがみが出るかもしれません。',
    '',
    ':train',
    'echo.',
    'echo === 3DGS を学習しています（いちばん時間がかかります）===',
    run(S.trainArgs(state, '%WS%', '%OUT%')),
    'if errorlevel 1 (',
    '  echo.',
    '  echo 学習が止まりました。GPU のメモリが足りないときは、ほかのソフトを閉じるか、',
    '  echo Web ページで仕上がりを「はやい」にして .bat を作り直してください。',
    '  goto :failed',
    ')',
    'echo.',
    'echo === 書き出しています ===',
    run(S.exportArgs('%OUT%', '%OUT%\\scene.spz')),
    'if errorlevel 1 goto :failed',
    run(S.exportArgs('%OUT%', '%OUT%\\scene.ply')),
    'if errorlevel 1 goto :failed',
    'echo.',
    ...(state.skybox ? [
      `set "SKY=${S.skyFile('%OUT%')}"`,
      `powershell -NoProfile -Command "${skyToPng('$env:SKY', "($env:OUT+'\\sky.png')")}"`,
      'if errorlevel 1 (echo 空を PNG に変換できませんでした。run フォルダーの background.webp を使ってください。) else echo 空は sky.png に保存しました。',
    ] : []),
    'echo できました。scene.spz と scene.ply を次のフォルダーに保存しました。',
    'echo "%OUT%"',
    'start "" "%OUT%"',
    'goto :end',
    '',
    ':retake',
    'echo.',
    'echo この動画からは 3DGS を作れませんでした。次のように撮り直してみてください。',
    ...RETAKE[state.preset].map(t => `echo   - ${batText(t)}`),
    'goto :end',
    '',
    ':failed',
    'echo.',
    'echo 途中で止まりました。上に出ているメッセージを確認してください。',
    'goto :end',
    '',
    'rem %1 = one photo every this many frames. Sets RC: 0, the exit code of sfm, or stop',
    ':cameras',
    'set "RC=stop"',
    'echo.',
    `echo === 動画から写真を取り出しています${state.mask ? '（人と車も隠します）' : ''} ===`,
    run(S.extractArgs(state, '%VIDEO%', '%WS%', '%~1')).replace('"%~1"', '%~1'),
    'if errorlevel 1 exit /b',
    'echo.',
    'echo === カメラの位置を調べています ===',
    run(S.sfmArgs(state, '%WS%')),
    'set "RC=%ERRORLEVEL%"',
    ...S.SFM_EXIT.ok.filter(c => c !== 0).map(c => `if "%RC%"=="${c}" set "RC=0"`),
    'exit /b',
    '',
    ':end',
    'echo.',
    'pause',
    '',
  ];
  return lines.join('\r\n');
}

export const batName = state => `make-3dgs_${state.preset}_${state.quality}.bat`;
