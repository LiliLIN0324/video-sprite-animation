# AGENTS.md

给任何能跑命令、能读写文件的 agent 的入口说明。完整方法在 `SKILL.md`，这里只放"必须知道"的部分。

## 什么时候把任务交给这个技能

用户提到：复刻视频里的动作、把视频做成动画、提取序列帧、生成 sprite sheet、帧动画播放器、按方向分组播放、从视频里保留声音。命中任意一条，先读 `SKILL.md`。

不接：任意角度 3D 旋转（做骨骼/模型）、实时改动作（参数化动画）、纯 UI 过渡（CSS 即可）。

## 三条硬规则

1. **"一模一样" = 截帧。** 禁止用 canvas/SVG/CSS 程序化重画角色去"还原"视频。重画一定对不上姿态和节奏。
2. **先探参数，再截帧。** `ffprobe` 拿真实帧率、分辨率、时长、有无音轨。不要按 30fps 假设源是 30fps。
3. **分组靠看。** 生成 `frames/` 后必须逐帧过一遍再写 `groups.json`，不要按"总帧数除以 6"均分。

## 标准命令

```bash
ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,nb_frames,duration \
  -of default=nw=1 input.mp4

node scripts/extract-frames.mjs --input input.mp4 --out frames --fps 15 \
  [--start 2.4] [--end 6.8] [--crop x,y,w,h] [--width 512] \
  [--key 0x00ff00 --similarity 0.12 --blend 0.04]

node scripts/build-atlas.mjs --frames frames --cols 8 --max 64 \
  --groups groups.json --out atlas
```

产物：`atlas-01.png…` + `atlas.json`。播放用 `templates/player-canvas.html` 或 `templates/player-three.html`，单文件、无需构建。

## 验收（交付前自查）

- 帧数 ≈ 时长 × fps（±2 帧）
- 图集里角色不跨帧漂移
- 循环组首尾接得上，`combo` 只播一次
- 同一段动作秒表对齐，误差 < 0.1s
- 首次播放无白帧（图集 `decode()` 完成后启动）

## 不要做

- 不把原始视频整个嵌进页面当作"动画"。
- 不在没确认的情况下删用户的 `frames/` 或原始视频。
- 不把含隐私画面（人脸、门牌、屏幕内容）的帧上传到公开仓库。
