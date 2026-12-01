#!/usr/bin/env node
/**
 * 从视频截取序列帧。只依赖系统 ffmpeg。
 *
 * node extract-frames.mjs --input in.mp4 --out frames --fps 15
 *   [--start 2.4] [--end 6.8]          按秒裁剪时间段
 *   [--crop x,y,w,h]                   裁切区域（在缩放前生效）
 *   [--width 512]                      输出宽度，高度按比例并偶数对齐
 *   [--key 0x00ff00] [--similarity .12] [--blend .04]   纯色背景抠透明
 *   [--format png|webp]                默认 png
 */
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { run } from './ffmpeg.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};
const has = (name) => argv.includes(`--${name}`);

const input = arg('input');
const outDir = arg('out', 'frames');
const fps = Number(arg('fps', 15));
const start = arg('start');
const end = arg('end');
const crop = arg('crop');
const width = arg('width');
const key = arg('key');
const similarity = arg('similarity', '0.12');
const blend = arg('blend', '0.04');
const format = arg('format', 'png');

if (!input) {
  console.error('缺少 --input <video>');
  process.exit(2);
}
if (!Number.isFinite(fps) || fps <= 0) {
  console.error('--fps 必须是正数');
  process.exit(2);
}

const filters = [`fps=${fps}`];

if (crop) {
  const parts = crop.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    console.error('--crop 格式为 x,y,w,h');
    process.exit(2);
  }
  const [x, y, w, h] = parts;
  filters.push(`crop=${w}:${h}:${x}:${y}`);
}

if (width) {
  // -2 保证高度是偶数，避免编码器报 yuv420p 尺寸错误
  filters.push(`scale=${Number(width)}:-2:flags=lanczos`);
}

if (has('key') && key) {
  filters.push(`colorkey=${key}:${similarity}:${blend}`);
}

await mkdir(outDir, { recursive: true });
// 清掉上一次的残留，避免帧数虚高
for (const f of await readdir(outDir).catch(() => [])) {
  if (/^frame_\d+\.(png|webp|jpg)$/i.test(f)) await rm(path.join(outDir, f));
}

const args = ['-hide_banner', '-loglevel', 'error', '-y'];
if (start) args.push('-ss', String(start));
if (end) args.push('-to', String(end));
args.push('-i', input);
args.push('-vf', filters.join(','));
if (format === 'webp') args.push('-c:v', 'libwebp', '-quality', '90');
else args.push('-c:v', 'png', '-pix_fmt', 'rgba');
args.push(path.join(outDir, `frame_%04d.${format}`));

await run('ffmpeg', args, { envVar: 'FFMPEG_PATH' });

const frames = (await readdir(outDir)).filter((f) => f.startsWith('frame_')).sort();
console.log(`已输出 ${frames.length} 帧 → ${path.resolve(outDir)}`);
if (frames.length === 0) {
  console.error('0 帧：检查 --start/--end 是否落在视频时长内。');
  process.exit(1);
}
