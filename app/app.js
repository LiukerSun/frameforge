import { drawIcons, icon } from './icons.js';
import { createTask, outputName } from './engine.js';
import { clearAbandonedExports, createCompressionTask } from './compress.js';
import { createImageTask, byteBudget } from './image.js';
import { media, formatNames } from './media.js';

const $ = id => document.getElementById(id);
const phoneLayout = window.matchMedia($('phone-style').media);
const desktopSettings = document.querySelector('.settings-body');
const sheet = $('settings-sheet');
const jobs = [];
const wasmInputLimit = 2 ** 31;
let batch = false;
let activeTask = null;
let activeJob = null;
let installEvent = null;
let kind = 'video';
const selectedModes = { video: 'copy', audio: 'audio', image: 'limit' };
const selectedFormats = new Map();
let noticeTimer;

drawIcons();
clearAbandonedExports().catch(error => console.warn('清理过期视频结果失败', error));
function message(text) {
  $('notice').textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').textContent = ''; }, 5500);
}
function size(bytes) {
  if (bytes < 1000) return bytes + ' B';
  if (bytes < 1000000) return (bytes / 1000).toFixed(1) + ' KB';
  if (bytes < 1_000_000_000) return (bytes / 1_000_000).toFixed(2) + ' MB';
  return (bytes / 1_000_000_000).toFixed(2) + ' GB';
}
function mode() { return document.querySelector('input[name=mode]:checked').value; }
function showDialog(title, content) {
  $('dialog-title').textContent = title;
  $('dialog-body').replaceChildren();
  if (typeof content === 'string') $('dialog-body').innerHTML = content;
  else $('dialog-body').append(content);
  $('dialog').showModal();
}
$('close').onclick = () => $('dialog').close();
$('guide').onclick = () => showDialog('使用指南',
  '<strong>视频</strong><p>无损换封装会复制音视频流。FFV1 将解码后的画面无损编码为 MKV。自动策略跳过 iPhone MOV 中的 mebx 辅助元数据；需要这些数据时可选严格保留全部轨道。</p>' +
  '<strong>大视频压缩</strong><p>10 GB 级视频可在本机分块读取和写入。选择「最小体积」可将分辨率降至最高 480p。MP4 使用 H.264，WebM 使用 VP9。导出主画面与主音轨，文件大小取决于时长和内容。请在页面关闭前下载结果。</p>' +
  '<strong>音频</strong><p>添加音频或视频，提取第一条音轨，或转换为 MP3、AAC（M4A）、WAV、FLAC。</p>' +
  '<strong>图片</strong><p>HEIC、HEIF 会在本机解码主照片，可转为 JPEG、PNG 或 WebP，也可设置每张的 MB 上限。JPEG、WebP 优先调整质量；允许缩小时可进一步降低分辨率。PNG 通过缩小尺寸降低体积。转为 JPEG 时透明区域以白色填充。</p>' +
  '<strong>导出与离线使用</strong><p>点击「开始转码」，完成后逐个下载。请在关闭页面前保存结果。首次联网打开并看到「离线可用」后，即可断网使用。</p>' +
  '<strong>格式与容量</strong><p>大视频压缩需要设备支持源编解码格式，并为输出预留本地磁盘空间。其他模式的单文件输入须小于 2 GiB，实际容量取决于浏览器内存。</p>');
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });
function installed() {
  $('install').hidden = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
installed();
window.addEventListener('appinstalled', () => { installEvent = null; $('install').hidden = true; });
$('install').onclick = async () => {
  if (installEvent) {
    const event = installEvent;
    installEvent = null;
    await event.prompt();
    await event.userChoice;
  } else {
    showDialog('安装 Frameforge', '<p>Chrome 或 Edge 可在浏览器菜单中选择「安装应用」。iPhone 或 iPad 可在 Safari 分享菜单中选择「添加到主屏幕」。</p><p>通过 HTTPS 或 localhost 打开，并等待页面底部显示「离线可用」，即可在断网后继续转码。</p>');
  }
};
function offlineStatus(text) { $('offline').lastElementChild.textContent = text; }
if ('serviceWorker' in navigator && window.isSecureContext) {
  offlineStatus('正在准备离线资源');
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const worker = reg.installing;
    if (worker) worker.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !reg.active) offlineStatus('离线缓存失败，联网刷新可重试');
    });
    return navigator.serviceWorker.ready;
  }).then(() => offlineStatus('离线可用')).catch(() => offlineStatus('离线缓存不可用'));
} else offlineStatus('当前环境无法离线使用');

function updateSummary() {
  const format = $('format').value === 'jpg' ? 'JPEG' : $('format').value.toUpperCase();
  const setting = media[kind].modes.find(option => option.id === mode());
  const limit = $('limit-mb').value;
  if (setting.id === 'compress') {
    $('settings-summary').textContent = format + ' · ' + $('compression-level').selectedOptions[0].text;
    return;
  }
  $('settings-summary').textContent = setting.id === 'limit' && Number(limit) > 0
    ? format + ' · 小于 ' + limit + ' MB' : format + ' · ' + setting.name;
}
function openSettings() {
  if (!sheet.open) sheet.showModal();
  $('edit-settings').setAttribute('aria-expanded', 'true');
}
function readLimit() {
  const input = $('limit-mb');
  try { return byteBudget(input.value); }
  catch (error) {
    if (phoneLayout.matches) openSettings();
    input.setCustomValidity(error.message);
    input.focus();
    input.reportValidity();
    return null;
  }
}
$('edit-settings').onclick = openSettings;
$('sheet-done').onclick = () => {
  if (mode() !== 'limit' || readLimit() !== null) sheet.close();
};
sheet.onclose = () => $('edit-settings').setAttribute('aria-expanded', 'false');
sheet.onclick = event => {
  if (event.target !== sheet) return;
  const bounds = sheet.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
    sheet.close();
};
$('limit-mb').oninput = () => { $('limit-mb').setCustomValidity(''); updateSummary(); };
$('compression-level').onchange = updateSummary;
$('dock-queue').onclick = () => {
  $('queue').scrollIntoView({ block: 'start' });
  $('queue-title').focus({ preventScroll: true });
};
function placeControls() {
  if (phoneLayout.matches) {
    $('sheet-fields').append($('settings-fields'));
    $('dock-actions').append($('run-actions'));
  } else {
    if (sheet.open) sheet.close();
    desktopSettings.append($('settings-fields'), $('run-actions'));
  }
  controls();
}
function controls() {
  const current = jobs.filter(job => job.kind === kind);
  const waiting = current.filter(job => job.state === 'waiting').length;
  $('count').textContent = current.length;
  const showResults = phoneLayout.matches && !batch && current.length > 0 && !waiting;
  const ready = showResults && current.length === 1 && current[0].state === 'done';
  const download = $('dock-download');
  download.hidden = !ready;
  if (ready) {
    const job = current[0];
    download.href = job.url;
    download.download = outputName(job.file.name, job.mode, job.format);
  } else download.removeAttribute('href');
  $('dock-queue').hidden = !showResults || ready;
  if (showResults && !ready) $('dock-queue').textContent = current.every(job => job.state === 'done')
    ? '查看结果（' + current.length + '）' : '查看任务';
  $('run-actions').hidden = showResults;
  $('run').disabled = !waiting || batch;
  $('run').hidden = batch;
  $('run').querySelector('span').textContent = waiting ? '开始转码（' + waiting + '）' : '开始转码';
  $('cancel').hidden = !batch;
  $('clear').disabled = !current.length || batch;
  $('mode-set').disabled = batch;
  $('format').disabled = batch || $('format').options.length < 2;
  for (const id of ['track-policy','compression-level','limit-mb','resize']) $(id).disabled = batch;
  for (const b of document.querySelectorAll('[data-kind]')) b.disabled = batch;
  $('edit-settings').disabled = batch;
  updateSummary();
}
function refreshFormats() {
  const entry = media[kind].modes.find(option => option.id === mode());
  selectedModes[kind] = entry.id;
  $('format').replaceChildren(...entry.formats.map(key => new Option(formatNames[key], key)));
  $('format').value = selectedFormats.get(entry.id) || entry.formats[0];
  $('image-options').hidden = mode() !== 'limit';
  $('track-options').hidden = kind !== 'video' || entry.id === 'compress';
  $('compression-options').hidden = entry.id !== 'compress';
  $('engine-label').textContent = entry.id === 'compress' ? 'WebCodecs · 本地视频压缩'
    : kind === 'image' ? 'Canvas · 本地图像处理' : 'FFmpeg.wasm';
  document.querySelector('label[for=format]').textContent = kind === 'video' ? '输出容器' : '输出格式';
  controls();
}
$('format').onchange = () => { selectedFormats.set(mode(), $('format').value); updateSummary(); };
$('mode-set').onchange = refreshFormats;
const empty = $('jobs').firstElementChild.cloneNode(true);
const modeTemplate = document.querySelector('#mode-set label').cloneNode(true);
function showKind(next) {
  if (batch || !Object.hasOwn(media, next)) return;
  kind = next;
  const profile = media[kind];
  for (const b of document.querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
  $('files').accept = profile.accept;
  $('drop').querySelector('h3').textContent = '将' + profile.label + '拖到这里';
  $('input-hint').textContent = profile.hint;
  $('pick').innerHTML = icon('plus') + '选择' + profile.label + '文件';
  document.querySelector('.film-art').hidden = kind !== 'video';
  const symbol = document.querySelector('.media-symbol');
  symbol.hidden = kind === 'video';
  symbol.innerHTML = icon(profile.icon);
  document.querySelectorAll('#mode-set label').forEach(label => label.remove());
  for (const option of profile.modes) {
    const label = modeTemplate.cloneNode(true);
    const input = label.querySelector('input');
    input.value = option.id; input.checked = option.id === selectedModes[kind];
    label.querySelector('strong').textContent = option.name;
    label.querySelector('small').textContent = option.help;
    label.querySelector('.mode-icon').innerHTML = icon(option.icon);
    $('mode-set').append(label);
  }
  const current = jobs.filter(job => job.kind === kind);
  $('jobs').replaceChildren(...(current.length ? current.map(job => job.row) : [empty]));
  refreshFormats();
}
for (const b of document.querySelectorAll('[data-kind]')) b.onclick = () => {
  history.replaceState(null, '', '#' + b.dataset.kind);
  showKind(b.dataset.kind);
};
window.addEventListener('hashchange', () => showKind(location.hash.slice(1)));
function button(label, name, action) {
  const b = document.createElement('button');
  b.className = 'icon-button';
  b.title = b.ariaLabel = label;
  b.innerHTML = icon(name);
  b.onclick = action;
  return b;
}
function sync(job) {
  const row = job.row;
  row.className = 'job ' + job.state;
  row.querySelector('.job-name').textContent = job.file.name;
  row.querySelector('.job-meta').textContent = size(job.file.size) + ' · ' + job.stage +
    (job.state === 'running' && job.percent !== null ? ' ' + job.percent + '%' : '') +
    (job.result ? ' · ' + job.format.toUpperCase() + ' · ' + size(job.result.size) +
      (job.kind === 'image' ? '（' + job.result.size.toLocaleString() + ' 字节）' : '') : '') +
    (job.detail ? ' · ' + job.detail : '');
  const progress = row.querySelector('progress');
  progress.hidden = job.state !== 'running';
  if (job.percent === null) progress.removeAttribute('value');
  else progress.value = job.percent;
  const error = row.querySelector('.job-message');
  error.textContent = job.error || '';
  error.hidden = !job.error;
}
function actions(job) {
  const area = job.row.querySelector('.job-actions');
  area.replaceChildren();
  if (job.state === 'running') return;
  if (job.url) {
    const a = document.createElement('a');
    a.href = job.url;
    a.download = outputName(job.file.name, job.mode, job.format);
    a.innerHTML = icon('install') + '下载';
    area.append(a);
    if (navigator.share && navigator.canShare) {
      const file = new File([job.result], a.download, { type: job.result.type });
      if (navigator.canShare({ files: [file] })) {
        const share = button('通过系统菜单分享或保存文件', 'share', async () => {
          try { await navigator.share({ files: [file] }); }
          catch (error) { if (error.name !== 'AbortError') message('未能打开系统分享，请使用下载。'); }
        });
        share.classList.add('share-action');
        area.append(share);
      }
    }
  }
  if (['failed', 'canceled'].includes(job.state)) {
    area.append(button('加入队列重试', 'retry', () => {
      job.stage = '等待处理'; job.state = 'waiting'; job.error = ''; job.percent = null;
      sync(job); actions(job); controls();
    }));
  }
  if (job.logs.length) area.append(button('查看任务日志', 'terminal', () => {
    const pre = document.createElement('pre');
    pre.textContent = job.logs.join('\n');
    showDialog('任务日志', pre);
  }));
  area.append(button('移除 ' + job.file.name, 'x', () => { remove(job); controls(); }));
}
function remove(job) {
  if (job.url) URL.revokeObjectURL(job.url);
  job.dispose?.();
  jobs.splice(jobs.indexOf(job), 1);
  job.row.remove();
  if (!jobs.some(j => j.kind === kind)) $('jobs').replaceChildren(empty);
}
$('clear').onclick = () => {
  for (const job of jobs.filter(j => j.kind === kind)) remove(job);
  controls();
};
function addFiles(files) {
  const issues = [];
  let largeVideo = false;
  for (const file of files) {
    if (!file.size || (kind !== 'video' && file.size >= wasmInputLimit)) {
      issues.push(file.name + (file.size ? ' 超出单文件限制（须小于 2 GiB）。' : ' 是空文件。'));
      continue;
    }
    if (kind === 'video' && file.size >= wasmInputLimit) largeVideo = true;
    if (!jobs.some(j => j.kind === kind)) $('jobs').replaceChildren();
    const row = document.createElement('article');
    row.innerHTML = '<span class="file-icon">' + icon('file') + '</span><div class="job-info"><div class="job-name"></div><div class="job-meta"></div><progress aria-label="转码进度" max="100" hidden></progress><div class="job-message" hidden></div></div><div class="job-actions"></div>';
    const job = { row, file, kind, logs: [], percent: null, stage: '等待处理', state: 'waiting' };
    jobs.push(job);
    $('jobs').append(row);
    sync(job); actions(job);
  }
  if (largeVideo && !batch && mode() !== 'compress') {
    document.querySelector('#mode-set input[value=compress]').checked = true;
    refreshFormats();
    issues.push('已为本批视频选择「大视频压缩」。');
  }
  controls();
  if (issues.length) message(issues.join(' '));
}
$('pick').onclick = () => $('files').click();
$('files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
let dragDepth = 0;
const drop = $('drop');
drop.ondragenter = e => { e.preventDefault(); dragDepth++; drop.classList.add('drag'); };
drop.ondragover = e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; };
drop.ondragleave = () => { if (--dragDepth <= 0) drop.classList.remove('drag'); };
drop.ondrop = e => { e.preventDefault(); dragDepth = 0; drop.classList.remove('drag'); addFiles(e.dataTransfer.files); };
for (const name of ['dragover', 'drop']) window.addEventListener(name, e => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});

async function convert(job, settings) {
  job.state = 'running'; job.percent = null; job.logs = []; job.error = ''; job.detail = '';
  Object.assign(job, settings);
  activeJob = job;
  sync(job); actions(job);
  const factory = job.mode === 'compress' ? createCompressionTask : job.kind === 'image' ? createImageTask : createTask;
  activeTask = factory(job.file, settings, {
    onStage(stage) { job.stage = stage; sync(job); },
    onLog(line) { job.logs.push(line); if (job.logs.length > 180) job.logs.shift(); },
    onDetail(note) { job.detail = note; sync(job); },
    onProgress(percent) { if (percent !== job.percent) { job.percent = percent; sync(job); } }
  });
  try {
    const result = await activeTask.execute();
    job.url = URL.createObjectURL(result);
    job.result = result;
    if (job.mode === 'compress') {
      job.dispose = activeTask.dispose;
      const saved = (1 - job.result.size / job.file.size) * 100;
      job.detail = '节省 ' + (saved > 99.9 ? '超过 99.9' : saved.toFixed(1)) + '%';
    }
    job.state = 'done'; job.stage = '已完成';
  } catch (err) {
    await activeTask.dispose?.();
    job.state = job.cancelRequested ? 'canceled' : 'failed';
    job.stage = job.cancelRequested ? '已取消' : '转换失败';
    job.error = job.cancelRequested ? '' : (err?.message || String(err));
    if (job.error) job.logs.push(job.error);
  } finally {
    job.cancelRequested = false;
    activeTask = null; activeJob = null;
    sync(job); actions(job);
  }
}
$('run').onclick = async () => {
  if (batch) return;
  const waiting = jobs.filter(j => j.kind === kind && j.state === 'waiting');
  const settings = { kind, mode: mode(), format: $('format').value, trackPolicy: $('track-policy').value };
  if (settings.mode === 'compress') settings.level = $('compression-level').value;
  else if (waiting.some(job => job.file.size >= wasmInputLimit)) {
    if (phoneLayout.matches) openSettings();
    message('队列中有达到 2 GiB 的视频，请选择「大视频压缩」。');
    return;
  }
  if (settings.mode === 'limit') {
    settings.maxBytes = readLimit();
    if (settings.maxBytes === null) return;
    settings.resize = $('resize').checked;
  }
  batch = true; controls();
  if (phoneLayout.matches) $('queue').scrollIntoView({ block: 'nearest' });
  try {
    for (const job of waiting) if (jobs.includes(job)) await convert(job, settings);
  } finally {
    batch = false; controls();
    message('本批处理结束。完成 ' + waiting.filter(j => j.state === 'done').length + ' 个，共 ' + waiting.length + ' 个任务。');
  }
};
$('cancel').onclick = () => {
  if (activeTask && activeJob) { activeJob.cancelRequested = true; activeTask.cancel(); }
};
showKind(Object.hasOwn(media, location.hash.slice(1)) ? location.hash.slice(1) : 'video');
phoneLayout.addEventListener('change', placeControls);
placeControls();
