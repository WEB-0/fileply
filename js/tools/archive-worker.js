const root = '/work';
const limit = 128 * 1024 ** 2;
const tooLarge = [
  '풀었을 때 128MB 또는 1,000개를 넘습니다.',
  'The archive expands beyond 128 MB or 1,000 entries.',
];
const invalid = [
  '파일이 손상되었거나 지원하지 않는 압축입니다. 일반 ZIP·7Z·RAR·TAR을 선택하세요.',
  'Invalid or unsupported archive. Choose a standard ZIP, 7Z, RAR or TAR.',
];

async function processArchive({ files, open, names, format }) {
  const base = 'https://cdn.jsdelivr.net/npm/7z-wasm@1.2.0/';
  const { default: SevenZip } = await import(base + '7zz.es6.js');
  let size = 0,
    count = 0,
    problem;
  function list(line) {
    if (line.startsWith('Path = ')) {
      count++;
      const path = line.slice(7);
      if (/^(?:[/\\]|[a-z]:)|(?:^|[/\\])\.\.(?:[/\\]|$)/i.test(path)) problem = invalid;
    }
    if (line.startsWith('Size = ')) size += Number(line.slice(7));
    if (line === 'Encrypted = +' || /^(Symbolic|Hard) Link = .+/.test(line)) problem = invalid;
    if (!Number.isSafeInteger(size) || size < 0 || size > limit || count > 1000) problem = tooLarge;
  }
  const app = await SevenZip({ locateFile: (name) => base + name, print: list, printErr() {} });
  const fs = app.FS;
  fs.mkdir(root);
  fs.chdir(root);
  function call(...args) {
    if (app.callMain([...args, '-bd', '-bsp0', '-y']) !== 0) throw Error();
  }
  if (open) {
    const input = '/input.' + names[0].split('.').pop().toLowerCase();
    fs.writeFile(input, new Uint8Array(await files[0].arrayBuffer()));
    call('l', '-slt', '-ba', input);
    if (problem) return { error: problem };
    if (!count) throw Error();
    call('x', '-aou', input);
  } else {
    for (const [i, file] of files.entries()) fs.writeFile(names[i], new Uint8Array(await file.arrayBuffer()));
  }
  const outputs = [];
  let total = 0;
  function collect(path, depth) {
    if (depth > 40) throw Error();
    for (const name of fs.readdir(path)) {
      if (name === '.' || name === '..') continue;
      const child = path + '/' + name;
      const stat = fs.lstat(child);
      if (fs.isDir(stat.mode)) collect(child, depth + 1);
      else if (fs.isFile(stat.mode)) {
        total += stat.size;
        if (total > limit || outputs.length >= 1000) throw Error();
        if (format === 'extract')
          outputs.push({ name, bytes: fs.readFile(child), note: child.slice(root.length + 1) });
        else outputs.push(name);
      } else throw Error();
    }
  }
  collect(root, 0);
  if (!outputs.length) throw Error();
  if (format === 'extract') return { outputs };
  const dest = '/out.' + format;
  call('a', '-t' + format, ...(format === 'tar' ? [] : ['-mx=3']), dest, '.');
  return {
    blob: new Blob([fs.readFile(dest)], {
      type: { zip: 'application/zip', '7z': 'application/x-7z-compressed', tar: 'application/x-tar' }[format],
    }),
  };
}
self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await processArchive(data));
  } catch {
    self.postMessage({ error: invalid });
  }
};
