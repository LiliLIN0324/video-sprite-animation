/**
 * 定位并运行 ffmpeg / ffprobe。
 *
 * Windows 上常见的是 .cmd 包装脚本（如 scoop/dsh 装的 shim），Node 的 spawn
 * 不能直接执行 .cmd，所以这里先把它指向的真实 .exe 解析出来。
 * 未找到时回退到 PATH，并给出可读的错误。
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const resolved = new Map();

function candidates(name) {
  const out = [];
  try {
    const found = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const line of found.split(/\r?\n/)) {
      const p = line.trim();
      if (p) out.push(p);
    }
  } catch {
    /* 不在 PATH 里，交给下面的回退 */
  }
  return out;
}

/** 从 .cmd/.bat 包装脚本里找出被调用的 .exe。 */
function unwrapShim(shimPath) {
  try {
    const text = readFileSync(shimPath, 'utf8');
    for (const m of text.matchAll(/"([^"]+\.exe)"/gi)) {
      if (existsSync(m[1])) return m[1];
    }
  } catch {
    /* 读不了就算了 */
  }
  return null;
}

export function resolveBin(name, envVar) {
  if (resolved.has(name)) return resolved.get(name);

  const fromEnv = envVar ? process.env[envVar] : null;
  if (fromEnv) {
    resolved.set(name, fromEnv);
    return fromEnv;
  }

  for (const cand of candidates(name)) {
    if (/\.exe$/i.test(cand) && existsSync(cand)) {
      resolved.set(name, cand);
      return cand;
    }
    if (/\.(cmd|bat)$/i.test(cand)) {
      const exe = unwrapShim(cand);
      if (exe) {
        resolved.set(name, exe);
        return exe;
      }
    }
  }

  // 回退：直接交给 PATH（Linux/macOS 通常到此为止）
  resolved.set(name, name);
  return name;
}

/** 运行子进程，输出直接透传到当前终端。 */
export function run(name, args, { envVar } = {}) {
  const bin = resolveBin(name, envVar);
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: 'inherit' });
    p.on('error', (err) => {
      if (err.code === 'ENOENT') {
        reject(new Error(`找不到 ${name}，请先安装并加入 PATH（或设置 ${envVar || name.toUpperCase() + '_PATH'}）`));
      } else reject(err);
    });
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${name} 退出码 ${code}`))));
  });
}

/** 运行并收集 stdout。 */
export function capture(name, args, { envVar } = {}) {
  const bin = resolveBin(name, envVar);
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args);
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err || `${name} 退出码 ${code}`))));
  });
}

/** 用 ffprobe 读视频/图片的宽高。 */
export async function probeSize(file) {
  const out = await capture('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0',
    file,
  ], { envVar: 'FFPROBE_PATH' });

  const [width, height] = out.trim().split(',').map(Number);
  if (!width || !height) throw new Error(`读不到 ${file} 的尺寸`);
  return { width, height };
}
