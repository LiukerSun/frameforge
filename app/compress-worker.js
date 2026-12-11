import { Input, BlobSource, MP4, QTFF, MATROSKA, WEBM, MPEG_TS, Output, StreamTarget, Mp4OutputFormat,
  WebMOutputFormat, Conversion, Quality, canEncodeAudio } from './vendor/mediabunny/mediabunny.js';

const presets = {
  small: { long: 854, short: 480, videoRate: 450_000, audioRate: 64_000 },
  balanced: { long: 1280, short: 720, videoRate: 1_200_000, audioRate: 96_000 },
  clear: { long: 1920, short: 1080, videoRate: 2_800_000, audioRate: 128_000 }
};
const send = (type, value) => self.postMessage({ type, value });

async function compress({ file, handle, format, level }) {
  const preset = presets[level];
  const mp4 = format === 'mp4';
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM, MATROSKA, MPEG_TS] });
  let disk;
  try {
    send('stage', '检查视频与音轨');
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('文件中没有可压缩的视频轨道。');
    const audio = await input.getPrimaryAudioTrack();
    const [w, h] = await Promise.all([video.getDisplayWidth(), video.getDisplayHeight()]);
    const scale = Math.min(1, preset.long / Math.max(w, h), preset.short / Math.min(w, h));
    const width = Math.max(2, Math.floor(w * scale / 2) * 2);
    const height = Math.max(2, Math.floor(h * scale / 2) * 2);
    const duration = await video.getDurationFromMetadata();
    const sourceRate = duration > 0 ? file.size * 8 / duration : Infinity;
    const videoRate = Math.round(Math.max(32_000, Math.min(preset.videoRate, sourceRate * 0.7 - (audio ? preset.audioRate : 0))));
    const audioCodec = mp4 ? 'aac' : 'opus';
    let audioOptions;
    if (audio) {
      const numberOfChannels = Math.min(2, await audio.getNumberOfChannels());
      const config = { numberOfChannels, sampleRate: 48_000, bitrate: preset.audioRate };
      if (await canEncodeAudio(audioCodec, config)) {
        audioOptions = { codec: audioCodec, numberOfChannels, sampleRate: config.sampleRate, quality: new Quality({ bitrate: config.bitrate }) };
      } else if (await audio.getCodec() === audioCodec) {
        audioOptions = { codec: audioCodec };
        send('log', '当前设备将直接复制兼容的主音轨。');
      } else {
        throw new Error('当前浏览器缺少 ' + audioCodec.toUpperCase() + ' 音频编码器。请切换输出容器或浏览器。');
      }
    }
    if (!handle.createSyncAccessHandle) throw new Error('此浏览器无法分块写入临时文件。请使用新版 Chrome 或 Edge。');
    disk = await handle.createSyncAccessHandle();
    const stream = new WritableStream({
      write({ position, data }) {
        if (disk.write(data, { at: position }) !== data.byteLength) throw new Error('写入不完整，请检查磁盘剩余空间。');
      }
    });
    const output = new Output({
      format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
      target: new StreamTarget(stream, { chunked: true, chunkSize: 2 ** 20 })
    });
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', tags: {}, showWarnings: false,
      video: { codec: mp4 ? 'avc' : 'vp9', width, height, fit: 'contain', quality: new Quality({ bitrate: videoRate }), forceTranscode: true },
      audio: audioOptions
    });
    for (const { track, reason } of conversion.discardedTracks) {
      const label = track.isVideoTrack() ? '视频' : '音频';
      send('log', label + '轨道 #' + track.id + '：' + reason);
      if (reason === 'no_encodable_target_codec') throw new Error('当前浏览器无法编码所选' + label + '格式。请切换输出容器或浏览器。');
      throw new Error('当前浏览器无法转换主' + label + '轨道，请检查源编码或更换浏览器。');
    }
    if (!conversion.isValid) throw new Error('没有可导出的音视频轨道。');
    send('log', (mp4 ? 'H.264' : 'VP9') + ' · ' + width + ' × ' + height + ' · 目标视频码率 ' + Math.round(videoRate / 1000) + ' kb/s');
    let previous = -1;
    conversion.onProgress = fraction => {
      const percent = Math.min(99, Math.floor(fraction * 100));
      if (Number.isFinite(percent) && percent !== previous) { previous = percent; send('progress', percent); }
    };
    send('stage', '正在压缩视频');
    await conversion.execute();
    disk.flush();
  } finally {
    disk?.close();
    input.dispose();
  }
}

self.onmessage = async ({ data }) => {
  try {
    await compress(data);
    send('done');
  } catch (error) {
    let message = error.message || String(error);
    if (error.name === 'UnsupportedInputFormatError') message = '大视频压缩支持 MP4、MOV、MKV、WebM 和 MPEG-TS，请检查文件格式。';
    if (error.name === 'QuotaExceededError') message = '浏览器磁盘空间不足。请释放空间后重试。';
    send('error', message);
  }
};
