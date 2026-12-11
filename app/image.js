const imageTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function inspectImage(file) {
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  const text = (bytes, start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (text(head, 4, 4) === 'ftyp' && head.length >= 16) {
    const brands = [text(head, 8, 4)];
    const end = Math.min(new DataView(head.buffer).getUint32(0), head.length);
    for (let i = 16; i + 4 <= end; i += 4) brands.push(text(head, i, 4));
    if (brands.some(b => ['msf1', 'hevc', 'hevx', 'hevm', 'hevs'].includes(b)))
      throw new Error('当前支持 HEIC 静态照片，此文件是图像序列。');
    if (!brands.some(b => b === 'avif' || b === 'avis') && brands.some(b => ['heic', 'heix', 'heim', 'heis', 'mif1', 'mif2'].includes(b)))
      return 'heic';
  }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (text(head, 0, 2) === 'BM') return 'bmp';
  if (text(head, 0, 4) === 'RIFF' && text(head, 8, 4) === 'WEBP') {
    if (text(head, 12, 4) === 'VP8X' && (head[20] & 2)) throw new Error('当前支持静态图片，此 WebP 含有动画。');
    return 'webp';
  }
  if (head[0] === 137 && text(head, 1, 3) === 'PNG') {
    // APNG declares its animation before the first image-data chunk.
    let offset = 8;
    while (offset + 8 <= file.size) {
      const header = new Uint8Array(await file.slice(offset, offset + 8).arrayBuffer());
      const chunk = text(header, 4, 4);
      if (chunk === 'acTL') throw new Error('当前支持静态图片，此 PNG 含有动画。');
      if (chunk === 'IDAT') return 'png';
      offset += new DataView(header.buffer).getUint32(0) + 12;
    }
    throw new Error('PNG 文件不完整。');
  }
  throw new Error('请选择 HEIC、HEIF、JPG、PNG、WebP 或 BMP 静态图片。');
}

async function openHeif(file, signal) {
  const worker = new Worker(new URL('./heif-worker.js', import.meta.url));
  let abort;
  try {
    const pixels = await new Promise((resolve, reject) => {
      abort = () => reject(new Error('任务已取消。'));
      if (signal.aborted) { abort(); return; }
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
      worker.onerror = () => reject(new Error('HEIC 解码器运行失败，请检查可用内存或重新加载应用。'));
      worker.postMessage(file);
    });
    const canvas = document.createElement('canvas');
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 HEIC 图片画布，请检查可用内存。');
    ctx.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    return canvas;
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}

async function openImage(file) {
  const url = URL.createObjectURL(file);
  const source = new Image();
  try {
    source.src = url;
    await source.decode();
    return source;
  } catch {
    throw new Error('浏览器无法解码此图片，请检查文件是否完整。');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function byteBudget(value) {
  const bytes = Math.ceil(Number(value) * 1000000) - 1;
  if (!Number.isSafeInteger(bytes) || bytes < 1) throw new Error('请输入有效的大小上限，单位为 MB，支持小数。');
  return bytes;
}

export function createImageTask(file, { mode, format, maxBytes, resize }, { onStage, onLog, onDetail }) {
  const canvas = document.createElement('canvas');
  const controller = new AbortController();
  function check() { if (controller.signal.aborted) throw new Error('任务已取消。'); }
  async function encode(quality) {
    check();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, imageTypes[format], quality));
    check();
    if (!blob?.size || blob.type !== imageTypes[format]) throw new Error('浏览器无法导出所选格式或尺寸，请尝试其他格式。');
    return blob;
  }
  async function execute() {
    let source;
    try {
      onStage('读取图片');
      const sourceFormat = await inspectImage(file);
      check();
      if (sourceFormat === 'heic') {
        onStage('解码 HEIC 主照片');
        source = await openHeif(file, controller.signal);
      } else source = await openImage(file);
      check();
      const originalWidth = source.naturalWidth ?? source.width;
      const originalHeight = source.naturalHeight ?? source.height;
      let width = originalWidth;
      let height = originalHeight;
      if (!width || !height) throw new Error('无法读取图片尺寸。');
      onLog('输入 ' + width + ' × ' + height + '，' + file.size + ' 字节');
      const limited = mode === 'limit';
      if (limited && (!Number.isSafeInteger(maxBytes) || maxBytes < 1)) throw new Error('大小上限无效。');
      function result(blob) {
        if (limited && blob.size > maxBytes) throw new Error('结果超过设定的体积上限。');
        onLog('输出 ' + width + ' × ' + height + '，' + blob.size + ' 字节');
        onDetail(width + ' × ' + height);
        return blob;
      }
      if (format === sourceFormat && (!limited || file.size <= maxBytes)) return result(file);
      while (true) {
        check();
        onStage((limited ? '匹配目标大小' : '转换图片格式') + ' · ' + width + ' × ' + height);
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: format !== 'jpg' });
        if (!ctx) throw new Error('当前浏览器无法创建图片画布。');
        if (format === 'jpg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height); }
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, width, height);
        let blob = await encode(0.95);
        if (!limited || blob.size <= maxBytes) return result(blob);
        if (format !== 'png') {
          let low = resize && (width > 1 || height > 1) ? 0.4 : 0;
          let high = 0.95;
          blob = await encode(low);
          if (blob.size <= maxBytes) {
            let best = blob;
            for (let i = 0; i < 6; i++) {
              const mid = (low + high) / 2;
              const candidate = await encode(mid);
              if (candidate.size <= maxBytes) { best = candidate; low = mid; } else high = mid;
            }
            return result(best);
          }
        }
        if (!resize) throw new Error('保持原尺寸无法达到目标。请允许缩小尺寸，或提高大小上限。');
        if (width === 1 && height === 1) throw new Error('目标小于此格式可生成的最小文件。请提高大小上限。');
        const ratio = Math.min(0.85, Math.sqrt(maxBytes / blob.size) * 0.95);
        // Scale both axes against the original so repeated reductions preserve aspect ratio.
        const longest = Math.max(1, Math.floor(Math.max(width, height) * ratio));
        const scale = longest / Math.max(originalWidth, originalHeight);
        width = Math.max(1, Math.round(originalWidth * scale));
        height = Math.max(1, Math.round(originalHeight * scale));
      }
    } finally {
      canvas.width = canvas.height = 0;
      if (source instanceof HTMLCanvasElement) source.width = source.height = 0;
    }
  }
  return { execute, cancel() { controller.abort(); } };
}
