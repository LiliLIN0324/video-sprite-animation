# 音频：从视频里把声音拿出来

图集只装画面。声音要单独处理，两条路：命令行提取（推荐）、浏览器内转码（需要"上传前就处理好"或在网页里换音轨时）。

## 一、ffmpeg 提取（默认做法）

```bash
# 直接转 MP3，体积小、兼容好
ffmpeg -i input.mp4 -vn -acodec libmp3lame -q:a 4 audio.mp3

# 要保真就留 AAC 原轨，不重编码
ffmpeg -i input.mp4 -vn -acodec copy audio.m4a

# 只要某一段
ffmpeg -ss 2.4 -to 6.8 -i input.mp4 -vn -acodec libmp3lame -q:a 4 clip.mp3

# 音画对齐用：先看视频起点是否有音频偏移
ffprobe -v error -select_streams a:0 -show_entries stream=start_time,duration -of default=nw=1 input.mp4
```

要点：

- `-vn` 必须有，否则会试图把视频流也塞进音频容器。
- `-q:a 4` 约 128–160kbps，做网页背景音足够；再高就是浪费。
- 循环播放的帧动画，音频通常也要循环：`<audio loop>`，或用 Web Audio 的 `AudioBufferSourceNode.loop = true`。
- 音画同步靠"同一个起点"：截帧用 `--start 2.4`，音频也用 `-ss 2.4`，不要一边裁一边不裁。

## 二、浏览器内：decodeAudioData + MediaRecorder

场景：用户拖进一个视频文件，页面要拿到可播放、可循环、可截取的音频 Blob，而不想调后端。

```js
async function videoToAudioBlob(file, { mimeType = 'audio/webm;codecs=opus', bitrate = 128000 } = {}) {
  const arrayBuffer = await file.arrayBuffer();

  // 1. 解码。decodeAudioData 能吃 mp4/webm 里的音轨（部分容器需要先 demux，见下）
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));

  // 2. 用 OfflineAudioContext 保证按真实采样率渲染，不受实时播放影响
  const offline = new OfflineAudioContext(
    audioBuffer.numberOfChannels,
    audioBuffer.length,
    audioBuffer.sampleRate,
  );
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();

  // 3. 送进 MediaStreamDestination，再用 MediaRecorder 编码
  const realtime = new AudioContext();
  const dest = realtime.createMediaStreamDestination();
  const player = realtime.createBufferSource();
  player.buffer = rendered;
  player.connect(dest);

  const recorder = new MediaRecorder(dest.stream, { mimeType, audioBitsPerSecond: bitrate });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  const done = new Promise((resolve) => (recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))));
  recorder.start();
  player.start();
  player.onended = () => recorder.stop();
  return done;
}
```

实际使用时的坑：

1. **`decodeAudioData` 对容器挑食。** mp4/m4a 在 Chrome 里通常可以，mkv/avi 往往直接抛 `EncodingError`。稳的做法是先用 ffmpeg 转一份 `m4a`/`webm` 再进浏览器；纯前端方案只适合"用户给的就是 mp4/webm"。
2. **必须由用户手势触发。** `AudioContext` 在自动播放策略下是 `suspended`，要在 click/drop 回调里 `await ctx.resume()`。
3. **MediaRecorder 是实时的。** 录 30 秒音频就要 30 秒。要快就用 `OfflineAudioContext` + `AudioWorklet` 直接写 PCM，或者干脆走 ffmpeg。
4. **Safari 的 `audio/mp4` 支持不稳。** 检测 `MediaRecorder.isTypeSupported()`，失败退回 `audio/webm`。
5. `player.onended` 在部分浏览器不触发，加一个 `setTimeout(renderDuration * 1000 + 200)` 兜底停录。

## 三、播放侧对齐

```js
// 帧动画和音频共用一个时钟，别各走各的
const t0 = performance.now();
function frameIndexAt(ms) {
  return Math.floor(((ms - t0) / 1000) * fps) % totalFrames;
}
```

用 `audio.currentTime` 驱动帧号，比 `requestAnimationFrame` 累加更稳——长时间播放不会漂。音频被暂停/拖动时，帧号自然跟着走。
