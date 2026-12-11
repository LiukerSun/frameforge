# Frameforge 媒体转码工作台

Frameforge 是一个可安装、可离线使用的视频、音频与图片处理工具。大视频压缩使用 WebCodecs，其余音视频模式通过 Web Worker 运行 FFmpeg WebAssembly。图片通过浏览器的解码器与 Canvas 编码。原始文件、日志与导出结果均留在当前设备。

## 本地运行

需要 Node.js 20 或更高版本。

```powershell
npm ci
npm run dev
```

打开 [本地工作台](http://127.0.0.1:4173/)，选择视频、音频或图片。点击选择文件按钮或拖入自己的文件，再选择处理模式和输出格式。每个入口有独立队列，任务完成后可单独下载。队列和下载链接只在当前页面有效。

## 处理模式

| 模式 | 视频处理 | 其他轨道 | 可选容器 |
| --- | --- | --- | --- |
| 无损换封装 | 直接复制编码流，保留原有画质 | 复制音频、字幕和其他可封装轨道 | MP4、MKV、MOV、WebM |
| 无损重编码 | 将解码后的画面以原像素格式编码为 FFV1 | 音频及其他兼容轨道直接复制 | MKV |
| 大视频压缩 | 有损压缩主画面，按档位等比缩小 | 导出主音轨 | MP4（H.264）、WebM（VP9） |

FFV1 适合需要保留解码像素的归档场景，输出可能显著大于源文件。两个无损模式默认跳过 Apple MOV 的 `mebx` 辅助数据轨，在结果中显示跳过数量。其他轨道、元数据和章节按目标容器能力保留。也可选择严格保留全部轨道，或仅保留音视频。导出前会检查所选轨道的编码、尺寸和像素格式。

### 压缩 10 GB 级视频

在「视频」中拖入文件，选择「大视频压缩」。添加达到 2 GiB 的视频时，页面会为本批视频自动选择该模式。默认的「最小体积」最高输出 480p，也可选择 720p 或 1080p 档位。竖屏按相同尺寸边界旋转适配，小画面保留原尺寸并对齐偶数像素。压缩适用于 MP4、MOV、MKV、WebM、MPEG-TS 中浏览器能解码的视频。仅导出主画面和主音轨。

点击「开始转码」，结束后查看实际大小、节省比例并下载。最终体积取决于片长、内容、源编码和所选档位。如果压缩结果更大或与原文件等大，任务会给出提示并清理该次输出。

使用支持 WebCodecs 与源私有文件系统（OPFS）的浏览器，如新版桌面 Chrome 或 Edge。编码期间请保持页面打开，为临时结果和下载副本预留磁盘空间。文件分块读取和写盘，移除任务或清空队列会清理对应的临时结果。关闭页面后遗留的临时结果会在下次打开时清理。

音频入口可复制音频或视频中的第一条音轨到 MKA、M4A 或 Ogg，也可转为 MP3、AAC（M4A）、FLAC 或 PCM WAV。MP3 和 AAC 使用有损编码；PCM WAV 按源解码采样精度输出。

图片支持读取静态 HEIC、HEIF、JPG、PNG、WebP、BMP，输出 JPEG、PNG 或 WebP。HEIC 和 HEIF 通过随应用缓存的 libheif WebAssembly 解码主照片，导出为普通 8 位图片。「转换图片格式」保持原尺寸。「按大小压缩」按每张图片分别校验大小，支持小数，1 MB 等于 1,000,000 字节。JPEG 和 WebP 会先调整编码质量；启用「必要时等比缩小尺寸」后可进一步降低分辨率，PNG 则直接调整尺寸。达不到目标会说明原因。JPEG 的透明区域填白，Canvas 重新编码会移除原文件的 EXIF 等元数据。

FFmpeg 模式通过 WORKERFS 按需读取输入，输出保存在内存中。除大视频压缩外，单个输入须小于 2 GiB，较小的文件也可能因输出体积或设备内存不足而失败。队列逐项执行，取消或结束任务会释放相应的 Worker，清空队列会释放下载链接。

## PWA 与静态部署

```powershell
npm run build
npm start
```

`npm run build` 将页面、Worker 和 WASM 核心复制到 `dist/`，并按文件内容生成离线缓存版本。将整个 `dist/` 放在同一个 HTTPS 静态站点下即可使用。服务器需以 `application/wasm` 返回 WASM 文件。单线程构建支持普通 HTTPS 静态托管。开发时可使用 localhost 或回环地址，设置环境变量 `PORT` 可修改本地端口。

首次打开会缓存应用及引擎资源。页脚显示「离线可用」后，可断网重新打开并处理新文件。离线缓存只保存应用资源。

## 源码

- `app/engine.js` 管理本地文件挂载、轨道检查、FFmpeg 参数和导出。
- `app/compress.js` 和 `app/compress-worker.js` 使用 Mediabunny 1.66.5（MPL-2.0）、WebCodecs 和 OPFS 处理大视频。[Mediabunny 源码](https://github.com/Vanilagy/mediabunny)
- `app/image.js` 管理静态图片解码、按大小压缩及图片导出。
- `app/heif-worker.js` 使用 libheif-js 1.23.5（LGPL-3.0）解码 HEIC / HEIF 主照片。测试样本包含两个图像项，第二项为主照片。[libheif-js](https://github.com/catdad-experiments/libheif-js)
- `app/app.js` 管理文件队列、取消、下载和 PWA 安装。
- `scripts/build.mjs` 与 `scripts/sw.template.js` 生成静态文件和离线缓存。

本项目使用 `@ffmpeg/ffmpeg` 0.12.15（MIT）及 `@ffmpeg/core` 0.12.10（GPL-2.0-or-later）。[FFmpeg.wasm 源码](https://github.com/ffmpegwasm/ffmpeg.wasm)
