# 播放实现：Canvas 与 Three.js

两种播放器吃同一份 `atlas.json`，差别只在"每一帧是什么"怎么换算成"画哪一块"。

## atlas.json 约定

```json
{
  "fps": 15,
  "frameWidth": 512,
  "frameHeight": 512,
  "frameCount": 108,
  "sheets": [
    { "file": "atlas-01.png", "cols": 8, "rows": 8, "count": 64, "first": 0 },
    { "file": "atlas-02.png", "cols": 8, "rows": 6, "count": 44, "first": 64 }
  ],
  "groups": {
    "idle":  { "loop": true,  "ranges": [[0, 23]] },
    "combo": { "loop": false, "ranges": [[88, 107]] }
  }
}
```

- 全局帧号 `g` 从 0 起；`sheets[].first` 是该图集第一帧的全局编号。
- `groups[].ranges` 是全局帧号的闭区间。
- 不写 `groups` 也能播（当"全部帧"用），只是没法按状态切。

## Canvas drawImage

一帧一次 `drawImage`，源矩形由列数算出：

```js
const col = local % cols;
const row = Math.floor(local / cols);
ctx.drawImage(img, col * fw, row * fh, fw, fh, dx, dy, fw * scale, fh * scale);
```

要注意的：

- **时间步要累加，不要 `requestAnimationFrame` 一帧走一格。** rAF 是 60Hz，动画是 15fps，累加 `dt` 到 `1/fps` 再进帧才不抖。
- 大图集先用 `await img.decode()`，否则第一帧可能画出空白。
- 缩放交给 CSS 或 `ctx.scale` 都行，但 `canvas.width` 保持帧原始尺寸，避免反复重建画布。
- 像素风加 `image-rendering: pixelated`；写实截帧保持平滑。
- 镜像用 `ctx.translate(w,0); ctx.scale(-1,1)`，别去生成镜像图集。

## Three.js UV

把整张图集当纹理，靠 `repeat` 限制到单帧，`offset` 平移到目标格：

```js
tex.repeat.set(1 / cols, 1 / rows);
tex.offset.set(col / cols, 1 - (row + 1) / rows);
```

**原点差异是唯一的坑**：Canvas 的 (0,0) 在左上，纹理采样在左下，所以行号要翻转。忘了翻转的表现是"帧在垂直方向上下颠倒地跳"。

其他：

- `tex.magFilter = LinearFilter`、`minFilter = LinearFilter`、`generateMipmaps = false`，否则相邻格会渗色（边缘出现隔壁帧的一条）。
- `tex.colorSpace = SRGBColorSpace`，否则颜色发灰。
- 多张图集时按帧换 `material.map`，换完 `material.needsUpdate = true`。
- 平面尺寸按 `frameWidth / frameHeight` 定，别用正方形拉伸。
- 想和 3D 场景混排，把 `MeshBasicMaterial` 换成 `MeshStandardMaterial` 就会吃光照；但截帧自带光影，通常不需要再打光。

## 性能

| 规模 | 建议 |
| --- | --- |
| ≤ 64 帧、单图集 ≤ 2048² | 直接一次加载，无需优化 |
| 100–300 帧 | 图集转 WebP（同画质约省 60%），或按帧组分文件、按需加载 |
| > 300 帧 | 降 fps 优先；其次按组拆图集，切换组时 `texture.dispose()` 旧图集 |

不要为每一帧建一个 `<img>`——100 个 DOM 图片对象的内存和 GC 成本远高于一张图集。

## 状态机

```js
// 单一真源：当前组 + 组内帧指针
const state = { group: 'idle', frame: 0, acc: 0 };

function step(dt, input) {
  const next = pickGroup(input, state.group);
  if (next !== state.group) { state.group = next; state.frame = 0; state.acc = 0; }
  const g = manifest.groups[state.group];
  const list = flatten(g.ranges);
  state.acc += dt;
  while (state.acc >= 1 / manifest.fps) {
    state.acc -= 1 / manifest.fps;
    if (state.frame + 1 < list.length) state.frame++;
    else if (g.loop) state.frame = 0;
    else break;              // 单次播放：停在最后一帧
  }
  return list[state.frame];
}
```

三个容易写错的地方：

1. 切组时**必须**把帧指针归零，否则新组从中间开始。
2. 单次播完要停住并置一个 `finished` 标志，不能继续累加时间。
3. 输入优先级写死（`combo > 方向 > idle`），不要让"同时按两个方向"在每帧随机决定。
