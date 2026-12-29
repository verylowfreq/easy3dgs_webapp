// Everything that depends on the Spirula Studio version lives in this file: flags, preset values, exit codes.
// For a new release, copy this file, adjust it, and change the import in app.js (and the tests).

export const VERSION = '2026.12.15';
export const DOWNLOAD_URL = 'https://github.com/harry7557558/spirula-studio/releases/tag/v2026.12.15';

// `spirula sfm auto`: 0 sound, 1 error, 2 nothing reconstructed, 3 partial, 4 written but not in metric scale
export const SFM_EXIT = { ok: [0, 4], failed: 2, partial: 3 };

const PRESET = {
  room:   { framesPerSec: 3, cap: 1000000, maxRes: 1920, floater: 'mild' },
  street: { framesPerSec: 2, cap: 700000,  maxRes: 1920, floater: 'mild' },
  open:   { framesPerSec: 2, cap: 1500000, maxRes: 1600, floater: 'moderate' },
};

const QUALITY = {
  fast:     { sfm: 'medium', steps: 7000,  cap: 0.5 },
  balanced: { sfm: 'high',   steps: 15000, cap: 1 },
  high:     { sfm: 'high',   steps: 30000, cap: 2 },
};

/** Source frames per extracted frame. The retry extracts twice as densely. */
export function frameSkip(state, retry = false) {
  const skip = Math.max(1, Math.round(state.fps / PRESET[state.preset].framesPerSec));
  return retry ? Math.max(1, Math.round(skip / 2)) : skip;
}

export function trainNumbers(state) {
  const p = PRESET[state.preset], q = QUALITY[state.quality];
  return { steps: q.steps, cap: Math.round(p.cap * q.cap), maxRes: p.maxRes };
}

const LANG = ['--lang', 'ja'];

// Each function returns an argument list. The caller supplies the paths and does the quoting for its shell.

// Masks are made here and not with `sam track`: that one names them by number, and sfm looks them up by the photo's name.
export function extractArgs(state, video, ws, skip) {
  const args = [...LANG, 'sam', 'extract', video, '-o', `${ws}\\images`, '--skip', String(skip), '--adaptive'];
  if (state.mask)
    args.push('--model', 'spirula-masks-small', '--text', 'person; vehicle', '--mask-mode', 'image', '--mask-out', `${ws}\\masks`);
  return args;
}

export const sfmArgs = (state, ws) =>
  [...LANG, 'sfm', 'auto', `${ws}\\images`, '-o', ws, '--sequence', '.', '--quality', QUALITY[state.quality].sfm];

export function trainArgs(state, ws, outDir) {
  const n = trainNumbers(state);
  const args = [...LANG, 'train', '3dgs', '--data', ws, '--output-dir-prefix', outDir, '--output-dir-name', 'run',
    '--num-iterations', String(n.steps), '--cap-max', String(n.cap), '--max-resolution', String(n.maxRes),
    '--floater-suppression', PRESET[state.preset].floater];
  // splats stop being added at the later of this step and 2500 steps before the end; the default (14000) is too late for a short run
  if (n.steps - 2500 < 14000) args.push('--refine-stop-iter', String(n.steps - 2500));
  if (state.mask) args.push('--distraction-robustness', 'mild');
  if (state.skybox) args.push('--background-mode', 'skybox');
  // without the first one, train never exits; the second one downloads 800 MB when it is on
  args.push('--disable-viewer', '1', '--eval-lpips', '0');
  return args;
}

// 1 = the usual orientation of splat files; 0 keeps Spirula's Z-up frame and other apps show the ground as a wall
// The learned sky. It is always an 8-bit WebP, whatever extension `spirula export-bg` is given.
export const skyFile = outDir => `${outDir}\\run\\background.webp`;

export const exportArgs = (outDir, file) => [...LANG, 'export', `${outDir}\\run`, file, '--y-up', '1'];
