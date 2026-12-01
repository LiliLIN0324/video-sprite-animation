#!/usr/bin/env node
/**
 * 把序列帧拼成精灵图集，并生成播放器可直接用的 atlas.json。
 * 只依赖系统 ffmpeg / ffprobe。
 *
 * node build-atlas.mjs --frames frames --out atlas [--cols 8] [--max 64]
 *   [--every 1]            每 N 帧取 1 帧
 *   [--groups groups.json] 传入分组定义（帧号 1 起，闭区间）
 *   [--fps 15]             写入 manifest 的播放帧率
 */
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { openSync, readSync, closeSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { run, probeSize } from './ffmpeg.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const framesDir = arg('frames', 'frames');
const outBase = arg('out', 'atlas');
const cols = Number(arg('cols', 8));
const maxPerSheet = Number(arg('max', 64));
const every = Number(arg('every', 1));
const groupsFile = arg('groups');
const fps = Number(arg('fps', 0));

if (!Number.isFinite(cols) || cols < 1) {
  console.error('--cols 必须是正整数');
  process.exit(2);
}

/** PNG 尺寸直接读 IHDR，不依赖图形库。 */
async function pngSize(file) {
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(24);
  readSync(fd, buf, 0, 24, 0);
  closeSync(fd);
  if (buf.toString('ascii', 1, 4) !== 'PNG') throw new Error(`${file} 不是 PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function sizeOf(file) {
  if (file.toLowerCase().endsWith('.png')) return pngSize(file);
  return probeSize(file);   // WebP/JPEG 走 ffprobe
}

const all = (await readdir(framesDir))
  .filter((f) => /\.(png|webp|jpg|jpeg)$/i.test(f))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

if (all.length === 0) {
  console.error(`${framesDir} 里没有帧`);
  process.exit(1);
}

const picked = all.filter((_, i) => i % every === 0);
const { width: frameWidth, height: frameHeight } = await sizeOf(path.join(framesDir, picked[0]));

// ffmpeg 的 image2 需要连续编号，先落到临时目录再拼
const tmp = path.join(os.tmpdir(), `sprite-${Date.now()}`);
await mkdir(tmp, { recursive: true });

const sheets = [];
const chunkCount = Math.ceil(picked.length / maxPerSheet);

for (let c = 0; c < chunkCount; c++) {
  const chunk = picked.slice(c * maxPerSheet, (c + 1) * maxPerSheet);
  for (let i = 0; i < chunk.length; i++) {
    await copyFile(
      path.join(framesDir, chunk[i]),
      path.join(tmp, `seq_${String(i + 1).padStart(4, '0')}${path.extname(chunk[i])}`),
    );
  }

  const rows = Math.ceil(chunk.length / cols);
  const file = `${outBase}-${String(c + 1).padStart(2, '0')}.png`;
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-framerate', '1', '-i', path.join(tmp, 'seq_%04d.png'),
    '-vf', `tile=${cols}x${rows}:padding=0:margin=0`,
    '-frames:v', '1', file,
  ]);

  sheets.push({
    file: path.basename(file),   // manifest 里只存文件名，播放器按同目录加载
    cols,
    rows,
    count: chunk.length,
    first: c * maxPerSheet,
  });

  for (const f of await readdir(tmp)) await rm(path.join(tmp, f), { force: true });
  if (c === 0) await new Promise((r) => setTimeout(r, 50));
}

await rm(tmp, { recursive: true, force: true });

// ---- 分组：帧号 1 起 → 全局 0 起 ----
const readJson = async (file) => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));

const groups = {};
let groupsMeta = {};
if (groupsFile) {
  const raw = await readJson(groupsFile);
  groupsMeta = raw;
  const src = raw.groups ?? raw;
  for (const [name, spec] of Object.entries(src)) {
    if (Array.isArray(spec)) {
      groups[name] = {
        loop: !['combo', 'enter', 'exit', 'hit'].includes(name),
        ranges: spec.map(([a, b]) => [a - 1, b - 1]),
      };
    } else if (spec && Array.isArray(spec.ranges)) {
      groups[name] = {
        loop: spec.loop !== false,
        ranges: spec.ranges.map(([a, b]) => [a - 1, b - 1]),
      };
    }
  }

  // 分组区间超出实际帧数时直接报错，避免播放到空白格
  for (const [name, g] of Object.entries(groups)) {
    for (const [a, b] of g.ranges) {
      if (a < 0 || b >= picked.length || a > b) {
        console.error(
          `groups.json 里的组 "${name}" 区间 ${a + 1}-${b + 1} 超出范围（共 ${picked.length} 帧）`,
        );
        process.exit(1);
      }
    }
  }
}

const manifest = {
  generator: 'video-sprite-animation/build-atlas.mjs',
  fps: fps || groupsMeta.fps || 15,
  frameWidth,
  frameHeight,
  frameCount: picked.length,
  sheets,
  groups,
};

await writeFile(`${outBase}.json`, JSON.stringify(manifest, null, 2));

console.log(`图集 ${sheets.length} 张 / 共 ${picked.length} 帧（单帧 ${frameWidth}×${frameHeight}）`);
console.log(`manifest → ${path.resolve(outBase + '.json')}`);
