---
name: video-sprite-animation
description: 把真实视频里的动作做成可播放的序列帧/精灵图动画。当用户说"复刻这段视频的动画""把视频里的猫/人物做成动画""提取序列帧""生成 sprite sheet""做帧动画播放器""按方向分帧组播放"，或需要从视频截帧、拼图集、用 Canvas drawImage 或 Three.js UV 在网页里播放、并保留原视频音频时使用。
---

# 视频精灵图动画

把视频变成网页里能播的帧动画。核心只有一句话：**用户要"一模一样"，就截帧，不要用代码重建。**

## 什么时候用

- 用户给一段视频（真人、宠物、游戏录屏、动效参考），要求"做成动画""复刻这个动作""放到网页里播"。
- 需要把视频拆成序列帧，按方向/状态分组（idle / up / down / left / right / combo），再按输入切换帧组。
- 需要精灵图（sprite sheet / atlas）+ 播放器，体积小、无视频解码依赖、可逐帧控制。

不适用：需要任意角度旋转的 3D 角色（应做骨骼/模型）、需要实时改动作（应做参数化动画）、纯 CSS 过渡能表达的 UI 动效。

## 铁律

1. **"一模一样"= 截帧。** 用 canvas/SVG/CSS 程序化重画，永远对不上原视频的姿态、节奏、光影和抖动。用户说"像视频里那样"，第一步就是 `ffmpeg` 拆帧。
2. **先定帧率，再截帧。** 24/25/30fps 是常见源；做成网页动画时 12–15fps 通常已经够顺，且图集小一半。不要一上来就抽 60fps。
3. **先定画幅，再截帧。** 裁到角色实际活动范围（`crop`），而不是整帧缩放到 512 宽——否则角色只占画面一角，播放时全是空白。
4. **背景要么透明，要么固定。** 绿幕/纯色背景先抠（`colorkey`）；实景背景要和用户确认是"带着背景一起播"还是"只要角色"。
5. **帧组边界由人定。** 分类靠看，不靠猜。生成图集后先自己看一遍，再写 `groups` 映射。

## 工作流

### 0. 探明素材

```bash
ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,nb_frames,duration,codec_name \
  -of default=nw=1 input.mp4
```

记下：分辨率、真实帧率（`r_frame_rate` 可能是 `30000/1001`）、时长、有无音轨。

### 1. 截帧

```bash
node scripts/extract-frames.mjs --input input.mp4 --out frames --fps 15
# 只取一段、只裁角色区域
node scripts/extract-frames.mjs --input input.mp4 --out frames --fps 15 \
  --start 2.4 --end 6.8 --crop 420,180,360,360 --width 512
```

`--crop x,y,w,h` 在缩放前生效，`--width` 指定输出宽（高按比例，偶数对齐）。输出 `frame_0001.png …`。

透明背景：

```bash
node scripts/extract-frames.mjs --input input.mp4 --out frames --fps 15 \
  --key 0x00ff00 --similarity 0.12 --blend 0.04
```

### 2. 看帧、分组

打开 `frames/` 逐帧看，把连续相同状态的帧归到一组。典型分组（以俯视/横版角色为例）：

| 组 | 含义 | 判定 |
| --- | --- | --- |
| `idle` | 待机 | 原地小幅呼吸/摆动，位移≈0 |
| `up` / `down` / `left` / `right` | 定向移动 | 角色朝向 + 位移方向一致 |
| `combo` | 连招/特殊动作 | 跨方向、非循环、一次性播完 |
| `enter` / `exit` | 出场/退场 | 单次，末尾停在最后一帧 |

写进 `groups.json`（帧号从 1 开始，闭区间）：

```json
{
  "fps": 15,
  "groups": {
    "idle":  [[1, 24]],
    "right": [[25, 40]],
    "left":  [[41, 56]],
    "up":    [[57, 72]],
    "down":  [[73, 88]],
    "combo": [[89, 108]]
  }
}
```

左右方向如果只是镜像，不要重复截——播放时 `scaleX(-1)` 即可，图集省一半。

### 3. 拼图集

```bash
node scripts/build-atlas.mjs --frames frames --cols 8 --groups groups.json --out atlas
```

产出：

- `atlas-01.png …`（每张最多 `cols × rows` 帧，自动分页）
- `atlas.json`：帧宽高、列行、每帧在图集中的索引、分组区间、fps

脚本只依赖 `ffmpeg`，不装 npm 包；PNG 尺寸直接从文件头读。

### 4. 播放

两种实现，按场景选：

| 方式 | 适合 | 代价 |
| --- | --- | --- |
| Canvas `drawImage` | 2D 页游、UI 角色、需要逐帧精确控制/描边/换色 | 每帧一次 draw call，图集大时注意显存 |
| Three.js UV 偏移 | 已在 3D 场景里、需要材质/光照/透视、和模型混排 | 多一层渲染管线，UV 需按 `1/cols, 1/rows` 归一化 |

直接可跑的模板：

- `templates/player-canvas.html` — 拖入图集 + `atlas.json` 即播，可切组、调 fps、镜像。
- `templates/player-three.html` — Three.js 平面 UV 播放，同一份 `atlas.json`。

关键代码（Canvas）：

```js
const cols = atlas.cols, rows = atlas.rows;
const fw = atlas.frameWidth, fh = atlas.frameHeight;
const i = frameIndex;
const sx = (i % cols) * fw, sy = Math.floor(i / cols) * fh;
ctx.drawImage(img, sx, sy, fw, fh, x, y, fw * scale, fh * scale);
```

关键代码（Three.js）：

```js
tex.repeat.set(1 / cols, 1 / rows);
tex.offset.set((i % cols) / cols, 1 - (Math.floor(i / cols) + 1) / rows);
// 注意 Three.js 纹理原点在左下，行号要翻转
```

### 5. 接输入

帧组切换不要在 `requestAnimationFrame` 里写 `if/else` 堆。用一个状态机：

```js
// 有输入 → 切到方向组；无输入 → 回 idle；combo 播完自动回 idle
function resolveGroup(keys, current) {
  if (current === 'combo' && !finished) return 'combo';
  if (keys.up) return 'up';
  if (keys.down) return 'down';
  if (keys.left) return 'left';
  if (keys.right) return 'right';
  return 'idle';
}
```

切组时把帧指针归零，但**同一组内不要重置**——否则连续移动会卡在第 1 帧。

### 6. 音频（可选）

视频里的声音要保留时，单独提取，不要塞进图集：

```bash
ffmpeg -i input.mp4 -vn -acodec libmp3lame -q:a 4 audio.mp3
```

需要"边录边转"或在浏览器里把任意视频音轨转成可播放的 Blob，见 `references/audio.md`（Web Audio `decodeAudioData` + `MediaRecorder`）。

## 验收

- [ ] 帧数 = 视频时长 × 目标 fps（±2 帧），没有丢帧、重复帧。
- [ ] 角色在图集里**没有跨帧位移**（相机没跟住时会晃，用 `crop` + 逐帧对齐修）。
- [ ] 每个帧组首尾能接上（循环组），`combo` 只播一次。
- [ ] 播放速度与源视频对得上：同一段动作数秒表，误差 < 0.1s。
- [ ] 图集总大小可接受：512×512 单帧 × 100 帧 PNG 约 3–8 MB，超过就降 fps 或转 WebP。
- [ ] 页面首次播放无白帧（图集 `decode()` 完成后再启动）。

## 常见坑

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 播放抖动 | `r_frame_rate` 是 29.97，按 30 抽帧 | 用 `-fps_mode cfr` 或按实际帧率抽 |
| 角色边缘有绿边 | 抠像 similarity 太低 | 提高 `similarity`，再加 `--blend` |
| 图集是黑底 | 源是透明视频但导出了 JPG | 全程 PNG/WebP |
| Three.js 帧错位 | 纹理原点在左下 | 行号翻转：`1 - (row+1)/rows` |
| 移动端糊 | `image-rendering` 默认平滑 | `image-rendering: pixelated`（像素风）或按 DPR 放大画布 |
| 首帧闪一下 | 图集未解码完就 draw | `await img.decode()` 再启动循环 |

## 目录

```
video-sprite-animation/
├── SKILL.md
├── README.md
├── AGENTS.md
├── scripts/
│   ├── extract-frames.mjs   截帧（ffmpeg 封装，含裁切/抠像/限时）
│   └── build-atlas.mjs      拼图集 + 生成 atlas.json
├── templates/
│   ├── player-canvas.html   Canvas drawImage 播放器
│   └── player-three.html    Three.js UV 播放器
├── references/
│   ├── frame-classification.md  分组判定与命名
│   ├── playback.md              两种播放实现与性能
│   └── audio.md                 音轨提取与浏览器转码
└── examples/
    ├── groups.json
    └── atlas.json
```
