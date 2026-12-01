<div align="center">

# 视频精灵图动画 · video-sprite-animation

**把视频里的动作原样搬进网页：截帧、拼图、按状态播。**

[![license](https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square)](LICENSE)
[![skill](https://img.shields.io/badge/Agent%20Skill-SKILL.md-6f42c1?style=flat-square)](SKILL.md)
[![ffmpeg](https://img.shields.io/badge/ffmpeg-required-007808?style=flat-square&logo=ffmpeg&logoColor=white)](scripts/extract-frames.mjs)
[![stars](https://img.shields.io/github/stars/LiliLIN0324/video-sprite-animation?style=flat-square)](https://github.com/LiliLIN0324/video-sprite-animation/stargazers)

[快速开始](#快速开始) · [工作流](#工作流) · [两种播放器](#两种播放器) · [目录结构](#目录结构)

</div>

---

## 它解决什么

需求常常长这样：「把这段视频里的猫做成网页动画，要一模一样。」然后走上一条歪路：

1. **用 canvas 重画一只猫。** 画了三天，动作对不上，节奏对不上，用户第一眼就说"不像"。
2. **把整段视频塞进 `<video>`。** 体积大、不能在任意位置播放、没法按方向切帧，还挡不住用户右键存下来。
3. **拿现成的 sprite 素材。** 姿势和原视频无关，等于换了个动作。

正确做法只有一条：**从原视频截帧，拼成图集，按帧组播放。**

- 帧来自原视频 → 姿态、光影、抖动天然一致。
- 图集是静态图 → 无解码依赖、可逐帧控制、体积可控。
- 帧组可切 → 待机/四向移动/连招是同一份素材的不同区间。

这个技能把这条链路固化成脚本 + 模板，避免每次从零调 ffmpeg 参数。

## 快速开始

**要求**：`ffmpeg` / `ffprobe` 在 PATH 里；拼图和截帧只需要它们，**不需要 npm install**。玩家模板是单文件 HTML，双击即开。

```bash
# 1. 截帧：15fps，只取 2.4–6.8 秒，裁到角色区域，输出 512 宽
node scripts/extract-frames.mjs --input cat.mp4 --out frames --fps 15 \
  --start 2.4 --end 6.8 --crop 420,180,360,360 --width 512

# 2. 分组：照着 frames/ 逐帧看，写 groups.json（见 references/frame-classification.md）
#    帧号从 1 起，闭区间

# 3. 拼图集：每张最多 64 帧，8 列
node scripts/build-atlas.mjs --frames frames --cols 8 --max 64 --groups groups.json --out atlas
```

得到 `atlas-01.png`（可能还有 `atlas-02.png`）和 `atlas.json`。然后打开：

- `templates/player-canvas.html` — 选 `atlas.json` + 图集，立刻播放，可切组、调帧率、镜像。
- `templates/player-three.html` — 同一份素材，用 Three.js 的 UV 偏移播放。

两个模板都支持把文件直接拖进页面。

## 工作流

```mermaid
flowchart LR
    A["源视频<br/>mp4 / mov / webm"] -->|"ffprobe 探参数"| B["帧率 / 画幅 / 音轨"]
    B -->|"extract-frames.mjs<br/>fps + crop + colorkey"| C["frames/*.png"]
    C -->|"逐帧看，划分组"| D["groups.json<br/>idle / 方向 / combo"]
    D -->|"build-atlas.mjs<br/>tile 拼图"| E["atlas-01.png + atlas.json"]
    E --> F["player-canvas.html<br/>drawImage"]
    E --> G["player-three.html<br/>UV offset"]
    B -->|"ffmpeg -vn"| H["audio.mp3"]
    H --> F
```

关键决策点：

| 决策 | 建议 | 理由 |
| --- | --- | --- |
| 帧率 | 12–15fps | 与原视频 24/30fps 观感差别不大，图集体积减半 |
| 画幅 | 裁到角色活动范围 | 否则角色只占画面一角，播放器里全是空白 |
| 背景 | 纯色就抠，实景先问 | `colorkey` 换透明；实景角色移动时背景会跟着抖 |
| 左右方向 | 能镜像就镜像 | 图集省一半，代价是光影反向 |
| 分页 | 单张别超 2048² | 移动端 GPU 纹理上限普遍 4096，留余量 |

## 两种播放器

| | Canvas `drawImage` | Three.js UV |
| --- | --- | --- |
| 适用 | 2D 页游、UI 角色、需要描边/滤镜/逐帧精确控制 | 已在 3D 场景、需要材质光照、和模型混排 |
| 每帧成本 | 一次 draw call | 一次纹理 offset 更新 |
| 主要坑 | 时间步要累加，不能一 rAF 一帧 | 纹理原点在左下，行号要翻转 |

```js
// Canvas
const col = local % cols, row = Math.floor(local / cols);
ctx.drawImage(img, col * fw, row * fh, fw, fh, 0, 0, fw, fh);

// Three.js
tex.repeat.set(1 / cols, 1 / rows);
tex.offset.set(col / cols, 1 - (row + 1) / rows);
```

细节见 [references/playback.md](references/playback.md)。

## 目录结构

```
video-sprite-animation/
├── SKILL.md                       技能定义（agent 入口）
├── AGENTS.md                      给 agent 的导入说明与硬规则
├── README.md
├── CHANGELOG.md
├── scripts/
│   ├── extract-frames.mjs         截帧：fps / 时间段 / 裁切 / 抠像
│   └── build-atlas.mjs            拼图集 + 生成 atlas.json（自动分页）
├── templates/
│   ├── player-canvas.html         Canvas 播放器（单文件）
│   └── player-three.html          Three.js UV 播放器（单文件）
├── references/
│   ├── frame-classification.md    分组判定、命名、边界
│   ├── playback.md                播放实现、性能、状态机
│   └── audio.md                   音轨提取与浏览器转码
└── examples/
    ├── groups.json                分组文件示例
    └── atlas.json                 生成的 manifest 示例
```

## 给 agent 用

把仓库放到 agent 的技能目录即可：

```bash
git clone https://github.com/LiliLIN0324/video-sprite-animation.git
mkdir -p ~/.qoder/skills
cp -r video-sprite-animation ~/.qoder/skills/video-sprite-animation
```

也可以只把 `AGENTS.md` 和 `SKILL.md` 丢进项目根目录，读一次就够。

## 几条硬规则

- 用户说"一模一样"→ 截帧。不要用 canvas/CSS 重画。
- 用户说"做成动画"但没给视频 → 先要视频，不要凭空生成动作。
- 抠像、裁切、改帧率前先备份原帧，`extract-frames.mjs` 会清掉输出目录里的旧帧。
- 图集超过 8MB 先降 fps，而不是先降分辨率——帧率对观感影响更小。

## License

[MIT](LICENSE)

<div align="center">

如果这个 skill 帮你省掉了"调 ffmpeg 参数调到怀疑人生"的那两个小时，点个 Star 就好。

</div>
