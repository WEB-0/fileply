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

function editing(ff, o, input) {
  const { video, track } = o;
  if (video && track && o.replace) {
    return [
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-vf',
      (o.fx === 'reverse' ? 'reverse,' : '') +
        'setpts=(PTS-STARTPTS)/' +
        o.speed / 100 +
        ',scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-af',
      o.filters + ',volume=' + o.level / 100 + ',apad',
      '-shortest',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
    ];
  }
  let a = '[0:a:0]',
    v = '[0:v:0]',
    graph = '';
  if (o.silence) {
    const spans = [];
    ff.setLogger(({ message }) => {
      const hit = /silence_(start|end):\s*([\d.]+)/.exec(message);
      if (hit) spans.push([hit[1], Number(hit[2])]);
    });
    if (ff.exec(...input, '-vn', '-af', 'silencedetect=n=' + o.threshold + 'dB:d=0.35', '-f', 'null', '-'))
      throw Error();
    ff.reset();
    ff.setLogger(() => {});
    const ranges = [];
    let prev = 0;
    for (const [type, time] of spans) {
      if (type === 'start' && time > prev + 0.06) ranges.push([prev, time]);
      if (type === 'end') prev = time;
    }
    if (!spans.length || spans.at(-1)[0] === 'end') ranges.push([prev]);
    if (!ranges.length || ranges.length > 120) throw Error();
    let pins = '';
    for (const [i, [start, end]] of ranges.entries()) {
      const trim = 'trim=start=' + start + (end ? ':end=' + end : '');
      if (video) graph += v + trim + ',setpts=PTS-STARTPTS[v' + i + '];';
      graph += a + 'a' + trim + ',asetpts=PTS-STARTPTS[a' + i + '];';
      pins += (video ? '[v' + i + ']' : '') + '[a' + i + ']';
    }
    graph +=
      pins + 'concat=n=' + ranges.length + ':v=' + (video ? 1 : 0) + ':a=1' + (video ? '[cutv]' : '') + '[cuta];';
    a = '[cuta]';
    v = '[cutv]';
  }
  graph += a + o.filters + '[mix]';
  if (track)
    graph +=
      ';[1:a:0]volume=' + o.level / 100 + '[extra];[mix][extra]amix=inputs=2:duration=first:normalize=0[final]';
  if (video)
    graph +=
      ';' +
      v +
      (o.fx === 'reverse' ? 'reverse,' : '') +
      'setpts=(PTS-STARTPTS)/' +
      o.speed / 100 +
      ',scale=trunc(iw/2)*2:trunc(ih/2)*2[picture]';
  const args = ['-filter_complex', graph];
  if (video) args.push('-map', '[picture]', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
  args.push('-map', track ? '[final]' : '[mix]', '-c:a', video ? 'aac' : audioCodecs[o.format]);
  if (o.format !== 'wav') args.push('-b:a', '192k');
  return args;
}

self.onmessage = async ({ data: { file, opts } }) => {
  let ff;
  try {
    const { default: create } = await import(base + 'ffmpeg-core.js');
    ff = await create({
      mainScriptUrlOrBlob: base + 'ffmpeg-core.js#' + btoa(JSON.stringify({ wasmURL: base + 'ffmpeg-core.wasm' })),
    });
  } catch {
    self.postMessage({ error: [
      '미디어 변환 엔진을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
      'Could not load the media engine. Check your internet connection and try again.',
    ] });
    return;
  }
  try {
    ff.setTimeout(600000);
    ff.setProgress(({ progress }) => {
      if (Number.isFinite(progress)) self.postMessage({ progress });
    });
    ff.FS.mkdir('/source');
    const blobs = [{ name: 'input', data: file }];
    if (opts.track) blobs.push({ name: 'track', data: opts.track });
    ff.FS.mount(ff.FS.filesystems.WORKERFS, { blobs }, '/source');
    const dest = '/output.' + opts.format;
    const input = ['-protocol_whitelist', 'file'];
    if (opts.start) input.push('-ss', String(opts.start));
    if (opts.end) input.push('-t', String(opts.end - opts.start));
    input.push('-i', '/source/input');
    const output = opts.studio ? editing(ff, opts, input) : outputArgs(opts);
    if (opts.track) input.push('-protocol_whitelist', 'file', '-i', '/source/track');
    const code = ff.exec(...input, '-map_metadata', '-1', ...output, dest);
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
