const base = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/';
const audioCodecs = { mp3: 'libmp3lame', m4a: 'aac', wav: 'pcm_s16le', flac: 'flac', ogg: 'libopus' };

function outputArgs({ format, size, mute, rate }) {
  if (audioCodecs[format]) {
    const args = ['-map', '0:a:0', '-vn', '-c:a', audioCodecs[format]];
    if (!['wav', 'flac'].includes(format)) args.push('-b:a', rate + 'k');
    return args;
  }
  const scale = "scale='min(" + size + ",iw)':-2:force_divisible_by=2:force_original_aspect_ratio=decrease";
  const args = ['-map', '0:V:0', '-vf', format === 'gif' ? 'fps=12,' + scale : scale];
  if (format === 'gif') return [...args, '-an'];
  if (mute) args.push('-an');
  else args.push('-map', '0:a:0?', '-c:a', format === 'mp4' ? 'aac' : 'libopus');
  args.push('-pix_fmt', 'yuv420p');
  return format === 'mp4'
    ? [...args, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-movflags', '+faststart']
    : [...args, '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '5', '-b:v', '1500k'];
}

self.onmessage = async ({ data: { file, opts } }) => {
  try {
    const { default: create } = await import(base + 'ffmpeg-core.js');
    const ff = await create({
      mainScriptUrlOrBlob: base + 'ffmpeg-core.js#' + btoa(JSON.stringify({ wasmURL: base + 'ffmpeg-core.wasm' })),
    });
    ff.setTimeout(600000);
    ff.setProgress(({ progress }) => {
      if (Number.isFinite(progress)) self.postMessage({ progress });
    });
    ff.FS.mkdir('/source');
    ff.FS.mount(ff.FS.filesystems.WORKERFS, { blobs: [{name:'input',data:file}] }, '/source');
    const dest = '/output.' + opts.format;
    const code = ff.exec(
      '-protocol_whitelist',
      'file',
      '-i',
      '/source/input',
      '-map_metadata',
      '-1',
      ...outputArgs(opts),
      dest,
    );
    if (code !== 0) throw Error();
    const bytes = ff.FS.readFile(dest);
    if (!bytes.length) throw Error();
    self.postMessage({ bytes }, [bytes.buffer]);
  } catch {
    self.postMessage({
      error: audioCodecs[opts.format]
        ? [
            '오디오 트랙과 파일 형식을 확인하세요. 긴 파일은 짧게 잘라 주세요.',
            'Check the audio track and format, or use a shorter clip.',
          ]
        : [
            '영상 트랙과 파일 형식을 확인하세요. 긴 영상은 짧게 잘라 주세요.',
            'Check the video track and format, or use a shorter clip.',
          ],
    });
  }
};
