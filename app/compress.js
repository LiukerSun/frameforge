const directoryName = 'frameforge-video-exports';
const lockName = name => directoryName + '/' + name;

// Results live as long as their queue entries. Web Locks also release when a tab crashes.
export async function clearAbandonedExports() {
  if (!navigator.storage?.getDirectory || !navigator.locks) return;
  const root = await navigator.storage.getDirectory();
  let dir;
  try { dir = await root.getDirectoryHandle(directoryName); }
  catch (error) { if (error.name === 'NotFoundError') return; throw error; }
  for await (const [name, entry] of dir.entries()) {
    if (entry.kind !== 'file') continue;
    await navigator.locks.request(lockName(name), { ifAvailable: true }, async lock => {
      if (lock) await dir.removeEntry(name).catch(error => {
        if (error.name !== 'NotFoundError') throw error;
      });
    });
  }
}

async function reserveExport(format) {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(directoryName, { create: true });
  const name = crypto.randomUUID() + '.' + format;
  let release;
  const lifetime = new Promise(resolve => { release = resolve; });
  const handle = await new Promise((resolve, reject) => {
    navigator.locks.request(lockName(name), async () => {
      resolve(await dir.getFileHandle(name, { create: true }));
      await lifetime;
    }).catch(reject);
  });
  async function remove() {
    try {
      // Worker termination can release the sync access handle just after the first removal attempt.
      for (let attempt = 0; ; attempt++) {
        try { await dir.removeEntry(name); return; }
        catch (error) {
          if (error.name !== 'NoModificationAllowedError' || attempt === 3) throw error;
          await new Promise(resolve => setTimeout(resolve, 50 * 2 ** attempt));
        }
      }
    } finally { release(); }
  }
  return { handle, remove };
}

export function createCompressionTask(file, { format, level }, { onStage, onProgress, onLog }) {
  const controller = new AbortController();
  const { signal } = controller;
  let entry;
  async function dispose() {
    if (!entry) return;
    const current = entry;
    entry = null;
    await current.remove().catch(error => console.warn('清理视频临时文件失败', error));
  }
  async function execute() {
    if (!window.VideoEncoder || !window.VideoDecoder || !navigator.storage?.getDirectory || !navigator.locks)
      throw new Error('大视频压缩需要 WebCodecs 和浏览器本地存储。请用新版 Chrome 或 Edge 通过 HTTPS 或 localhost 打开。');
    try {
      onStage('准备本地临时文件');
      entry = await reserveExport(format);
      signal.throwIfAborted();
      const worker = new Worker(new URL('./compress-worker.js', import.meta.url), { type: 'module' });
      await new Promise((resolve, reject) => {
        signal.onabort = () => reject(signal.reason);
        worker.onerror = event => reject(new Error(event.message || '无法启动本地视频压缩引擎。'));
        worker.onmessage = ({ data }) => {
          if (data.type === 'stage') onStage(data.value);
          if (data.type === 'progress') onProgress(data.value);
          if (data.type === 'log') onLog(data.value);
          if (data.type === 'error') reject(new Error(data.value));
          if (data.type === 'done') resolve();
        };
        worker.postMessage({ file, handle: entry.handle, format, level });
      }).finally(() => {
        signal.onabort = null;
        worker.terminate();
      });
      const result = await entry.handle.getFile();
      signal.throwIfAborted();
      if (!result.size) throw new Error('压缩结果为空。');
      if (result.size >= file.size) throw new Error('此档位的结果没有比原文件更小。可尝试更低档位或保留原文件。');
      return result.slice(0, result.size, 'video/' + format);
    } catch (error) {
      await dispose();
      if (error.name === 'QuotaExceededError') throw new Error('浏览器磁盘空间不足。请释放空间后重试。');
      throw error;
    }
  }
  return { execute, cancel() { controller.abort(); }, dispose };
}
