// Only operate on capabilities obtained while enumerating the picked directory.
// File System Access doesn't expose Unix modes, resource forks, all links or a
// compare-and-remove operation. A move here preserves bytes and relative paths,
// not modification dates. Don't modify the same tree in another app mid-transfer.
export const HOLDING = 'Fileply 보관함';
const MAX_ITEMS = 20000, MAX_DEPTH = 24, CHUNK = 2 * 1024 * 1024;
// An unfinished download can still be resumed. Only offer recovery.
const resumable = /\.(?:part|partial|crdownload|download)$/i;
const READY = '.fileply-ready';
const batchPattern = /^\d{8}-\d{6}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const normalize = s => s.normalize('NFC');
const excluded = new Set([
  HOLDING, 'Windows', 'Windows.old', 'WinSxS', 'System32', 'SysWOW64', 'Program Files',
  'Program Files (x86)', 'ProgramData', 'AppData', 'System Volume Information', '$Recycle.Bin',
  'Users', 'System', 'Applications', 'Library', 'Keychains', 'Cookies', 'Application Support',
  'private', 'usr', 'etc', 'bin', 'sbin', 'dev', 'var', 'opt', 'root', 'Volumes', 'home',
  'node_modules', 'vendor', 'venv', 'DerivedData', 'Pods', 'FileHistory', 'Backups.backupdb',
  'Backup', 'Backups', '백업', 'WindowsImageBackup', 'Mobile Documents',
  'Startup', '시작프로그램', 'Start Menu', 'LaunchAgents', 'LaunchDaemons', 'LoginItems', 'StartupItems',
  'CloudStorage', 'iCloud Drive', 'Google Drive', 'Dropbox', 'System Data',
].map(s => normalize(s).toLowerCase()));
function segment(s) {
  return typeof s === 'string' && !!s && s.length <= 255 && !/[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s) &&
    !/[. ]$/.test(s) && !/^(con|nul|prn|aux|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s);
}
function directory(s) {
  return segment(s) && !s.startsWith('.') && !/versionarchive$/i.test(s) && !batchPattern.test(s) && !/^(?:credentials?|secrets?|tokens?|passwords?|비밀번호|인증서)$/i.test(normalize(s)) && !excluded.has(normalize(s).toLowerCase()) &&
    !/^(?:OneDrive|GoogleDrive|Dropbox)(?:$|[- ])/i.test(s) &&
    !/\.(app|bundle|framework|photoslibrary|backupbundle|sparsebundle|xcodeproj|xcworkspace|git)$/i.test(s);
}
function fileName(s) {
  if (!segment(s)) return false;
  if (s.startsWith('.')) return s === '.DS_Store';
  return !/(?:^|[._ -])(passwords?|credentials?|secrets?|tokens?|id_(rsa|ed25519)|keychain|login data|cookies|비밀번호|인증서)(?:[._ -]|$)/i.test(normalize(s)) &&
    !/^(?:autorun\.inf|desktop\.ini|ntuser\.dat|login data|web data|local state|history)$/i.test(s) &&
    !/\.(?:exe|msi|dll|scr|cpl|cmd|bat|com|hta|vbs|vbe|js|jse|wsf|ps1|sh|zsh|command|scpt|workflow|plist)$/i.test(s) &&
    !/\.(?:lnk|alias|url|webloc|desktop|p12|pfx|pem|key|kdbx|keychain-db|mobileprovision|cer|keystore)$/i.test(s);
}
export function safePath(path) {
  if (typeof path !== 'string' || path.length > 4096) return false;
  const parts = path.split('/');
  return parts.length <= MAX_DEPTH + 2 && fileName(parts.pop()) && parts.every(directory);
}
function isLink(h) {
  return h.kind === 'symlink' || h.isSymlink === true || h.isSymbolicLink === true ||
    (typeof h.isSymbolicLink === 'function' && h.isSymbolicLink());
}
function checkRoot(root) {
  if (root?.kind !== 'directory' || !directory(root.name) || isLink(root))
    throw new DOMException('Protected folder', 'SecurityError');
}
function check(signal) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
}
function fail(reason) { throw Object.assign(new Error(reason), { reason }); }
const sameMetadata = (a,b) => a.size === b.size && a.lastModified === b.lastModified;
const samePath = (a,b) => Array.isArray(a) && a.length === b.length &&
  a.every((s,i) => normalize(s) === normalize(b[i]));

// An entry's display path is never a source of file-system authority. Receipts
// are memory-only, scoped to a verified destination handle and its exact bytes.
// Reopening the app permits restoring older batches but never purging them.
const sources = new WeakMap(), receipts = new Map();
function receiptKey(batch, parts) { return batch + '/' + normalize(parts.join('/')); }
function remember(key, receipt) {
  if (receipts.size >= MAX_ITEMS) receipts.delete(receipts.keys().next().value);
  receipts.set(key, receipt);
}
export async function scanDirectory(root, { signal, onProgress, accept, measureOnly = false } = {}) {
  checkRoot(root);
  check(signal);
  const result = {entries:[], held:[], skipped:0, limited:false};
  let count = 0, capped = false;
  async function walk(dir, parents, batch, holdingRoot = false) {
    check(signal);
    if (capped) return;
    const children = [];
    try {
      for await (const h of dir.values()) {
        check(signal);
        if (dir===root && normalize(h.name)===HOLDING) continue;
        if (count >= MAX_ITEMS) { result.limited = capped = true; break; }
        if (++count % 40 === 0) onProgress?.(count,null);
        children.push(h);
      }
    } catch (e) {
      if (dir === root || signal?.aborted || e.name === 'NotAllowedError') throw e;
      result.skipped++;
      return;
    }
    // Leave entire working copies alone, even the files alongside .git.
    if (!holdingRoot && !batch && capped && !measureOnly) {
      // A repository marker might be among the unvisited entries.
      result.skipped+=children.length;
      return;
    }
    if (!holdingRoot && children.some(h=>/^(?:\.git|\.svn|\.hg)$/i.test(h.name))) {
      result.skipped += children.length;
      return;
    }
    if (holdingRoot) children.sort((a,b)=>b.name.localeCompare(a.name));
    for (const child of children) {
      check(signal);
      if (isLink(child)) { result.skipped++; continue; }
      const name = child.name;
      if (holdingRoot) {
        if (child.kind === 'directory' && batchPattern.test(name)) await walk(child,[],name);
        else result.skipped++;
        continue;
      }
      const parts = [...parents,name], path = parts.join('/');
      if (batch && !parents.length && name === READY) continue;
      // App scans enter only allowed template prefixes. Never filter out recovery items.
      if (!batch && accept && !accept(path,child.kind==='directory')) { result.skipped++; continue; }
      if (child.kind === 'directory') {
        if (!directory(name)) result.skipped++;
        else if (parts.length > MAX_DEPTH) { result.limited = true; result.skipped++; }
        else await walk(child,parts,batch);
        continue;
      }
      if (child.kind !== 'file' || !safePath(path)) { result.skipped++; continue; }
      try {
        const file = await child.getFile();
        const full = batch ? [HOLDING,batch,...parts] : parts;
        const key = batch && receiptKey(batch,parts);
        const marker = batch && await readyMarker(root,batch,key,file.size);
        const receipt = batch && receipts.get(key);
        const canPurge = !!(!resumable.test(name) && receipt && receipt.digest===marker.digest && sameMetadata(receipt,file) &&
          await receipt.handle.isSameEntry(child));
        const entry = batch ? {file,path,batch,canPurge} : {file,path};
        if (!measureOnly) sources.set(entry, {root,dir,handle:child,parts,full,batch,file,path,receipt,marker});
        (batch ? result.held : result.entries).push(entry);
      } catch (e) {
        if (e.name === 'NotAllowedError') throw e;
        result.skipped++;
      }
    }
  }
  // Account for the holding tree first. A large source folder should not
  // hide freshly moved files behind the scan limit on the next review.
  let holding;
  try { if (!measureOnly) holding = await root.getDirectoryHandle(HOLDING); }
  catch (e) {
    if (e.name === 'NotAllowedError') throw e;
    if (e.name !== 'NotFoundError') result.skipped++;
  }
  if (holding) {
    if (!isLink(holding) && samePath(await root.resolve(holding),[HOLDING])) {
      count++;
      await walk(holding,[],null,true);
    } else result.skipped++;
  }
  await walk(root,[],null);
  check(signal);
  onProgress?.(count,null);
  return result;
}

// Re-open the parent chain for both reads and writes. A project can appear
// after discovery. Worktrees may use a .git file instead of a directory.
async function checkedParent(root,full,create=false) {
  checkRoot(root);
  let dir=root;
  for (let i=0; i<full.length; i++) {
    if (isLink(dir)) fail('changed');
    if (i===0 || full[0]!==HOLDING) {
      for (const name of ['.git','.svn','.hg']) {
        try { await dir.getDirectoryHandle(name); }
        catch (e) {
          if (e.name==='NotFoundError') continue;
          if (e.name==='TypeMismatchError') fail('changed');
          throw e;
        }
        fail('changed');
      }
    }
    if (i+1<full.length) dir=await dir.getDirectoryHandle(full[i],{create});
  }
  if (!samePath(await root.resolve(dir),full.slice(0,-1))) fail('changed');
  return dir;
}

async function current(root, source) {
  const {dir,handle,full,file} = source;
  if (isLink(dir) || isLink(handle) || !samePath(await root.resolve(handle),full)) fail('changed');
  const parent=await checkedParent(root,full);
  if (!(await dir.isSameEntry(parent))) fail('changed');
  const fresh = await parent.getFileHandle(full.at(-1));
  if (isLink(fresh) || !(await fresh.isSameEntry(handle))) fail('changed');
  const live = await fresh.getFile();
  if (!sameMetadata(live,file)) fail('changed');
  return live;
}

async function newDestination(root, full) {
  const dir=await checkedParent(root,full,true);
  const name = full.at(-1);
  // create:true alone will also open an existing empty file. Probe first.
  try {
    await dir.getFileHandle(name);
    fail('exists');
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e;
  }
  const handle = await dir.getFileHandle(name,{create:true});
  const file = await handle.getFile();
  if (file.size !== 0 || isLink(handle) || !samePath(await root.resolve(handle),full)) fail('exists');
  return {dir,handle,file,full,root};
}

async function copyFile(source, dest, signal) {
  let writer;
  try {
    writer = await dest.handle.createWritable({mode:'exclusive'});
    await current(dest.root,dest);
    for (let i=0; i<source.size; i+=CHUNK) {
      check(signal);
      await writer.write(source.slice(i,i+CHUNK));
    }
    await current(dest.root,dest);
    check(signal);
    await writer.close();
  } catch (e) {
    try { await writer?.abort(); } catch { /* may already be closed */ }
    // create:true makes an empty placeholder before the writer exists. Undo
    // that creation only if it is still the same, untouched empty entry.
    try {
      await current(dest.root,dest);
      await dest.dir.removeEntry(dest.full.at(-1));
    } catch { /* external replacement, access lost or already gone */ }
    throw e;
  }
  dest.file = await dest.handle.getFile();
  if (dest.file.size !== source.size) fail('verify');
}

function equal(a,b) {
  if (a.length !== b.length) return false;
  for (let i=0;i<a.length;i++) if (a[i]!==b[i]) return false;
  return true;
}

async function digest(bytes) {
  const data = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(data,b=>b.toString(16).padStart(2,'0')).join('');
}

// A marker is the commit record for a verified payload. Its name is derived
// from the enumerated path. Its fixed-size contents hold no paths to follow.
// Interrupted writes without a complete marker are not presented for restore.
async function readyMarker(root,batch,key,size,sum) {
  const name = await digest(new TextEncoder().encode(key));
  const full = [HOLDING,batch,READY,name];
  let dir = root;
  if (sum) {
    const dest = await newDestination(root,full);
    await copyFile(new Blob([size+' '+sum]),dest);
    dir = dest.dir;
  } else {
    for (const part of full.slice(0,-1)) {
      dir = await dir.getDirectoryHandle(part);
      if (isLink(dir)) fail('invalid');
    }
  }
  const handle = await dir.getFileHandle(name);
  const file = await handle.getFile();
  if (file.size>90 || !samePath(await root.resolve(handle),full) || isLink(handle)) fail('invalid');
  const [length,hash,...extra] = (await file.text()).split(' ');
  if (length!==String(size) || !/^[0-9a-f]{64}$/.test(hash) || extra.length || (sum && sum!==hash)) fail('verify');
  return {dir,handle,file,full,digest:hash};
}

async function verify(file, copy, signal) {
  const sums = [];
  for (let i=0; i<file.size; i+=CHUNK) {
    check(signal);
    const bytes = new Uint8Array(await file.slice(i,i+CHUNK).arrayBuffer());
    if (bytes.length!==Math.min(CHUNK,file.size-i)) fail('verify');
    if (copy) {
      const readback = new Uint8Array(await copy.slice(i,i+CHUNK).arrayBuffer());
      if (!equal(bytes,readback)) fail('verify');
    }
    const sum = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    sums.push(sum);
  }
  return digest(await new Blob(sums).arrayBuffer());
}

async function discardMarker(root,marker) {
  if (!marker) return;
  try {
    const file = await current(root,marker);
    if (await file.text() !== await marker.file.text()) return;
    await marker.dir.removeEntry(marker.full.at(-1));
  } catch { /* keep an unexpected replacement or unreachable file */ }
}

// A duplicate is only expendable while its retained counterpart is intact.
// Use the original capability and re-read bytes, including on a later purge.
async function checkKeeper(root,keeper,live,signal) {
  try {
    const file = await current(root,keeper);
    if (file.size !== live.size) fail('keeper');
    await verify(live,file,signal);
    await current(root,keeper);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    fail('keeper');
  }
}

async function transfer(root, entry, op, batch, signal, keepers) {
  const source = sources.get(entry);
  if (!source || source.root !== root || !!source.batch !== (op !== 'hold') ||
      source.path !== entry.path || source.file !== entry.file || (source.batch && source.batch !== entry.batch))
    fail('invalid');
  const key = receiptKey(source.batch || batch,source.parts);
  const receipt = source.batch && receipts.get(key);
  if (op === 'purge' && (resumable.test(source.file.name) || !receipt || receipt !== source.receipt || !entry.canPurge)) fail('invalid');
  if (receipt && (!sameMetadata(receipt,source.file) || !(await receipt.handle.isSameEntry(source.handle))))
    fail('changed');
  const live = await current(root,source);
  check(signal);
  let keeper;
  if (op === 'hold' && keepers?.has(entry)) {
    keeper = sources.get(keepers.get(entry));
    if (!keeper || keeper.root !== root || keeper.batch || await keeper.handle.isSameEntry(source.handle)) fail('keeper');
  } else if (op === 'purge') keeper = receipt.keeper;
  if (keeper) await checkKeeper(root,keeper,live,signal);
  if (source.batch) {
    // Verify older held bytes before creating any files in the original tree.
    await current(root,source.marker);
    const signature = await verify(live,null,signal);
    if (source.marker.digest!==signature || (receipt && receipt.digest!==signature)) fail('changed');
    check(signal);
  }
  let dest, signature;
  if (op !== 'purge') {
    const full = source.batch ? source.parts : [HOLDING,batch,...source.parts];
    dest = await newDestination(root,full);
    if (await dest.handle.isSameEntry(source.handle)) fail('invalid');
    await copyFile(live,dest,signal);
    signature = await verify(live,dest.file,signal);
    if (source.batch && source.marker.digest!==signature) fail('changed');
    check(signal);
  }
  // Never erase a source after an incomplete write, cancellation, changed
  // snapshot, swapped handle or a mismatched/absent in-session purge receipt.
  let marker;
  try {
    if (!source.batch) {
      await current(root,source);
      marker = await readyMarker(root,batch,key,dest.file.size,signature);
      await current(root,marker);
    }
    if (dest) {
      // Re-open both files after the commit marker is written. An external
      // writer could have replaced bytes while preserving size and timestamp.
      const srcNow=await current(root,source), copyNow=await current(root,dest);
      if (await verify(srcNow,copyNow,signal)!==signature) fail('changed');
      await current(root,dest);
    }
    if (keeper) await current(root,keeper);
    await current(root,source);
    check(signal);
    await source.dir.removeEntry(source.parts.at(-1));
  } catch (e) {
    await discardMarker(root,marker);
    throw e;
  }
  sources.delete(entry);
  if (op === 'hold') {
    remember(key,{handle:dest.handle,size:dest.file.size,lastModified:dest.file.lastModified,digest:signature,keeper});
  } else {
    receipts.delete(key);
    await discardMarker(root,source.marker);
  }
}

async function run(root,entries,op,{signal,onProgress,keepers} = {}) {
  checkRoot(root);
  const result = {moved:[],failed:[],cancelled:false};
  const batch = new Date().toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-') + '-' + crypto.randomUUID();
  const work = async()=>{
    for (const entry of entries) {
      if (signal?.aborted) break;
      try {
        await transfer(root,entry,op,batch,signal,keepers);
        result.moved.push(entry);
      } catch (e) {
        if (signal?.aborted && e.name==='AbortError') break;
        const reason = e.reason || ({
          NotAllowedError:'permission', SecurityError:'permission', NotFoundError:'changed',
          NotReadableError:'changed', TypeMismatchError:'exists',
        })[e.name] || 'error';
        result.failed.push({entry,reason});
      }
      onProgress?.(result.moved.length+result.failed.length,entries.length);
    }
    result.cancelled = !!signal?.aborted;
    return result;
  };
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('fileply-cleaner-change',work) : work();
}

export const holdFiles = (root,entries,options) => run(root,entries,'hold',options);
export const restoreFiles = (root,entries,options) => run(root,entries,'restore',options);
export const purgeHeld = (root,entries,options) => run(root,entries,'purge',options);
