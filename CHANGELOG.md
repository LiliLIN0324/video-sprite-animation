# Changelog

## 0.1.0 — 2026-12-02

首个公开版本。

- `scripts/extract-frames.mjs`：ffmpeg 截帧封装，支持 fps / 时间段 / 裁切 / 缩放 / 纯色抠像，导出 PNG 或 WebP。
- `scripts/build-atlas.mjs`：把序列帧拼成图集，自动按 `--max` 分页；纯 Node + ffmpeg，零依赖；直接读 PNG 头拿尺寸。
- `templates/player-canvas.html`：单文件 Canvas 播放器，支持多图集、按组切换、调帧率、镜像、拖拽加载。
- `templates/player-three.html`：Three.js UV 播放器，处理纹理左下原点翻转。
- `references/`：分组判定、播放实现与性能、音频提取与浏览器转码。
- `AGENTS.md`：agent 导入入口与硬规则。

### 已知限制

- 抠像只支持纯色键控，不做语义分割。
- 浏览器内音频转码依赖 `decodeAudioData` 的容器支持，mkv/avi 需先经 ffmpeg。
- 图集分页后，跨页的帧组不会自动合并，播放器按 `first + count` 定位。
