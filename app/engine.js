import { FFmpeg } from './vendor/api/classes.js';

const coreURL = new URL('./vendor/core/ffmpeg-core.js', import.meta.url).href;
const mime = { mp4: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm',
  mka: 'audio/x-matroska', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav', mp3: 'audio/mpeg' };

export function outputName(name, mode, format) {
  const stem = name.replace(/\.[^.]+$/, '') || 'media';
  const suffix = { copy: 'remux', ffv1: 'ffv1', extract: 'audio', audio: 'converted',
    compress: 'compressed', limit: 'compressed', image: 'converted' }[mode];
  return stem + '.' + suffix + '.' + format;
}

function fatalReason(log, mode) {
  if (/out of memory|memory access out of bounds|cannot enlarge memory|Aborted\(OOM|allocation failed/i.test(log))
    return '浏览器可用内存不足。请尝试较短的视频或桌面浏览器。';
  if (/pixel format|pixel formats|auto_scale|formats supported by the filter/i.test(log) && mode === 'ffv1')
    return 'FFV1 无法原样保留该像素格式。可改用无损换封装。';
  if (/not supported in container|could not find tag|not currently supported|only vp|could not write header|codec not supported|not supported by the muxer/i.test(log))
    return '输出容器与源轨道不兼容。请尝试其他容器，例如 MKV。';
  return '转换失败。请查看任务日志中的 FFmpeg 错误。';
}

async function probe(ff, path, report) {
  const code = await ff.ffprobe(['-v', 'error', '-show_error', '-show_entries',
    'stream=index,codec_type,codec_name,codec_tag_string,pix_fmt,width,height,sample_fmt,sample_rate,channels,bits_per_raw_sample:stream_disposition=attached_pic',
    '-of', 'json', '-o', report, path]);
  // Core 0.12.10 can leave ret at -1 after writing a successful ffprobe report.
  const text = await ff.readFile(report, 'utf8').catch(() => '');
  const data = text && JSON.parse(text);
  if (code > 0 || data?.error || !Array.isArray(data?.streams))
    throw new Error('无法读取媒体轨道。请检查文件是否完整，以及浏览器引擎是否支持此格式。');
  return data.streams;
}

function isPictureStream(stream) {
  return stream.codec_type === 'video' && !stream.disposition?.attached_pic;
}

function checkStreams(source, output, mode) {
  // Muxers may reorder tracks. Match by codec and decoded image format.
  const remaining = [...output];
  for (const track of source) {
    const transcode = mode === 'ffv1' && isPictureStream(track);
    const codec = transcode ? 'ffv1' : track.codec_name;
    const index = remaining.findIndex(item => item.codec_type === track.codec_type && item.codec_name === codec
      && (!isPictureStream(track) || (item.width === track.width && item.height === track.height && item.pix_fmt === track.pix_fmt)));
    if (index < 0) throw new Error('输出未能保留输入轨道或像素格式。请尝试其他容器。');
    remaining.splice(index, 1);
  }
}

function audioPlan(track, mode, format) {
  if (!track) throw new Error('文件中没有音轨。请选择音频文件或带音轨的视频。');
  if (mode === 'extract') return { args: ['-c:a', 'copy'], codec: track.codec_name };
  if (format === 'wav') {
    const sampleFormat = track.sample_fmt?.replace(/p$/, '');
    const pcm = { u8: 'pcm_u8', s16: 'pcm_s16le', s32: Number(track.bits_per_raw_sample) === 24 ? 'pcm_s24le' : 'pcm_s32le',
      s64: 'pcm_s64le', flt: 'pcm_f32le', dbl: 'pcm_f64le' }[sampleFormat];
    if (!pcm) throw new Error('无法确定源音频的采样精度。');
    return { args: ['-c:a', pcm], codec: pcm };
  }
  if (format === 'flac') return { args: ['-c:a', 'flac'], codec: 'flac' };
  if (format === 'mp3') return { args: ['-c:a', 'libmp3lame', '-b:a', '192k'], codec: 'mp3' };
  return { args: ['-c:a', 'aac', '-b:a', '192k'], codec: 'aac' };
}

export function createTask(file, { kind = 'video', mode, format, trackPolicy = 'auto' }, { onStage, onLog, onProgress, onDetail }) {
  const ff = new FFmpeg();
  let canceled = false;
  let encoding = false;
  const errors = [];
  ff.on('log', ({ type, message }) => {
    onLog(message);
    if (type === 'stderr') {
      errors.push(message);
      if (errors.length > 80) errors.shift();
    }
  });
  ff.on('progress', ({ progress }) => {
    if (encoding && Number.isFinite(progress)) onProgress(Math.min(99, Math.max(0, Math.round(progress * 100))));
  });

  async function execute() {
    try {
      onStage('加载本地引擎');
      await ff.load({ coreURL });
      const extension = file.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] || '';
      const name = 'source' + extension;
      const input = '/media/' + name;
      const output = '/export.' + format;
      await ff.createDir('/media');
      // WORKERFS reads slices from the File on demand instead of copying the entire input into WASM memory.
      const mounted = await ff.mount('WORKERFS', { blobs: [{ name, data: file }] }, '/media');
      if (!mounted) throw new Error('当前引擎无法挂载本地文件。');
      onStage('检查输入轨道');
      const tracks = await probe(ff, input, '/input.json');
      let selected = tracks;
      const args = ['-hide_banner', '-xerror', '-noautorotate', '-i', input];
      let expectedAudio;
      if (kind === 'audio') {
        const plan = audioPlan(tracks.find(t => t.codec_type === 'audio'), mode, format);
        expectedAudio = plan.codec;
        args.push('-map', '0:a:0', '-map_chapters', '-1', ...plan.args);
      } else {
        if (!tracks.some(isPictureStream)) throw new Error('文件中没有可转换的视频轨道。');
        if (trackPolicy === 'auto') selected = tracks.filter(t => !(t.codec_type === 'data' && t.codec_tag_string === 'mebx'));
        if (trackPolicy === 'av') selected = tracks.filter(t => isPictureStream(t) || t.codec_type === 'audio');
        const skipped = tracks.filter(t => !selected.includes(t));
        if (skipped.length) {
          const tags = [...new Set(skipped.map(t => t.codec_tag_string || t.codec_type))].join('、');
          const note = '跳过 ' + skipped.length + ' 条辅助轨道（' + tags + '）';
          onLog(note); onDetail?.(note);
        }
        for (const t of selected) args.push('-map', '0:' + t.index);
        args.push('-map_metadata', '0', '-map_chapters', '0', '-c', 'copy');
        if (mode === 'ffv1') args.push('-c:V', 'ffv1', '-pix_fmt:V', '+', '-vsync', '0', '-enc_time_base:V', '-1');
      }
      args.push(output);
      onLog('ffmpeg ' + args.join(' '));
      onStage({ copy: '正在换封装', ffv1: '正在无损编码', extract: '正在提取音轨', audio: '正在编码音频' }[mode]);
      encoding = true;
      const code = await ff.exec(args);
      encoding = false;
      if (code !== 0) {
        const log = errors.join('\n');
        const index = log.match(/could not find tag for codec .*? in stream #(?:0:)?(\d+)/i)?.[1];
        const bad = index === undefined ? null : (kind === 'audio' ? tracks.filter(t => t.codec_type === 'audio') : selected)[Number(index)];
        if (bad) throw new Error(format.toUpperCase() + ' 不支持轨道 #' + bad.index + '（' + [bad.codec_name, bad.codec_tag_string].filter(Boolean).join(' / ') + '）。' +
          (bad.codec_type === 'data' ? '请选择自动策略或仅保留音视频。' : '请选择其他输出容器。'));
        if (kind === 'audio' && mode === 'extract') throw new Error('当前音轨无法直接写入所选容器，可改用 MKA 或转换音频格式。');
        throw new Error(fatalReason(log, mode));
      }
      onStage('校验输出轨道');
      const exported = await probe(ff, output, '/output.json');
      if (kind === 'audio') {
        if (exported.length !== 1 || exported[0].codec_type !== 'audio' || exported[0].codec_name !== expectedAudio)
          throw new Error('输出未通过音轨校验。');
      } else checkStreams(selected, exported, mode);
      const data = await ff.readFile(output);
      if (!data.byteLength) throw new Error('生成的文件为空。');
      return new Blob([data], { type: mime[format] });
    } catch (err) {
      if (canceled) throw new Error('任务已取消。');
      if (/memory access out of bounds|out of memory|Aborted\(OOM/i.test(String(err))) throw new Error(fatalReason(String(err), mode));
      throw err;
    } finally {
      ff.terminate();
    }
  }
  return { execute, cancel() { canceled = true; ff.terminate(); } };
}
