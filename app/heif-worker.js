// One worker per photo releases the decoder's WASM heap on completion or cancellation.
self.onmessage = async ({ data: file }) => {
  try {
    importScripts('./vendor/heif/libheif.js');
    const response = await fetch('./vendor/heif/libheif.wasm');
    if (!response.ok) throw new Error('HEIC 解码器加载失败，请联网刷新后重试。');
    const heif = await self.libheif({ wasmBinary: new Uint8Array(await response.arrayBuffer()) });
    const decoder = new heif.HeifDecoder();
    const images = decoder.decode(new Uint8Array(await file.arrayBuffer()));
    const photo = images.find(image => image.is_primary()) || images[0];
    if (!photo) throw new Error('无法读取 HEIC 的主照片。请检查文件是否完整。');
    const width = photo.get_width();
    const height = photo.get_height();
    const data = new Uint8ClampedArray(width * height * 4);
    const pixels = await new Promise(resolve => photo.display({ width, height, data }, resolve));
    if (!pixels) throw new Error('无法解码此 HEIC 照片。');
    self.postMessage({ width, height, data: pixels.data }, [pixels.data.buffer]);
  } catch (error) {
    self.postMessage({ error: error?.message || 'HEIC 解码失败。' });
  }
};
