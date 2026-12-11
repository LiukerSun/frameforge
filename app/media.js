export const media = {
  video: {
    label: '视频', icon: 'film', hint: '支持 MP4、MOV、MKV、WebM 等格式',
    accept: 'video/*,.mkv,.mov,.avi,.m4v,.webm,.ts,.mts,.m2ts,.flv,.ogv,.wmv,.mpg,.mpeg,.mxf',
    modes: [
      { id: 'copy', name: '无损换封装', help: '复制原始音视频流，速度快', icon: 'layers', formats: ['mp4', 'mkv', 'mov', 'webm'] },
      { id: 'ffv1', name: '无损重编码', help: '使用 FFV1 编码，适合归档', icon: 'chip', formats: ['mkv'] },
      { id: 'compress', name: '大视频压缩', help: '支持 10 GB 级文件，有损压缩以节省空间', icon: 'sliders', formats: ['mp4', 'webm'] }
    ]
  },
  audio: {
    label: '音频', icon: 'audio', hint: '支持 MP3、WAV、FLAC、M4A，也可从视频提取音频',
    accept: 'audio/*,video/*,.flac,.wav,.mp3,.m4a,.aac,.aif,.aiff,.ogg,.opus,.mka,.mkv,.mov,.mp4,.webm',
    modes: [
      { id: 'audio', name: '转换音频格式', help: '将第一条音轨导出为音频文件', icon: 'audio', formats: ['mp3', 'wav', 'flac', 'm4a'] },
      { id: 'extract', name: '无损提取音轨', help: '复制第一条音轨，保留原始编码', icon: 'layers', formats: ['mka', 'm4a', 'ogg'] }
    ]
  },
  image: {
    label: '图片', icon: 'image', hint: '支持 HEIC、HEIF、JPG、PNG、WebP、BMP 静态图片',
    accept: 'image/heic,image/heif,image/jpeg,image/png,image/webp,image/bmp,.heic,.heif,.hif,.jpg,.jpeg,.png,.webp,.bmp',
    modes: [
      { id: 'limit', name: '按大小压缩', help: '为每张导出图片设置体积上限', icon: 'sliders', formats: ['jpg', 'png', 'webp'] },
      { id: 'image', name: '转换图片格式', help: '保持原尺寸，转换为所选格式', icon: 'image', formats: ['jpg', 'png', 'webp'] }
    ]
  }
};
export const formatNames = {
  mp4: 'MP4 (.mp4)', mkv: 'Matroska (.mkv)', mov: 'QuickTime (.mov)', webm: 'WebM (.webm)',
  mp3: 'MP3 · 192 kb/s', wav: 'WAV · PCM', flac: 'FLAC', m4a: 'M4A (.m4a)', mka: 'Matroska Audio (.mka)', ogg: 'Ogg (.ogg)',
  jpg: 'JPEG (.jpg) · 透明区域转白底', png: 'PNG (.png) · 支持透明', webp: 'WebP (.webp) · 支持透明'
};
