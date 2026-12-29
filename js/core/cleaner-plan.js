// Fileply folder rules. No absolute paths, filesystem handles or write operations here.
const day = 86400000;
export const kinds = ['cache','temp','log','partial','installer','duplicate','large'];
export const defaults = {days:30,largeMB:100,enabled:kinds};
export const sumBytes = rows => rows.reduce((total,row)=>total+row.file.size,0);

function rule(entry, large) {
  const {path,file} = entry;
  const name = file.name.toLowerCase();
  if (['.ds_store','thumbs.db','ehthumbs.db','ehthumbs_vista.db'].includes(name)) return 'metadata';
  if (/\.(tmp|temp)$/i.test(name)) return 'temporary';
  if (/\.(crdownload|part|partial|download)$/i.test(name)) return 'download';
  if (/\.(mdmp|dmp|crash)$/i.test(name)) return 'dump';
  if (/\.log(?:\.\d{1,5})?(?:\.gz)?$/i.test(name)) return 'log';
  if (/\.(msi|msix|msixbundle|dmg|pkg|appinstaller|apk)$/i.test(name) ||
      /^(?:setup|install|installer)[-_.\d ]*\.exe$/i.test(name)) return 'package';
  // Only generated names in known cache layouts. A folder called Cache can also contain user documents.
  if (/(?:^|\/)(?:cache_data|gpucache|shadercache|code cache\/(?:js|wasm)|d3dscache)\//i.test(path)
      && /^(?:f_[\da-f]+|data_\d+|[\da-f]{12,}(?:_[0-9s])?|[\da-f-]+\.cache)$/i.test(name)) return 'render';
  if (name.endsWith('.cache')) return 'cache';
  return file.size>=large ? 'large' : null;
}

const category = { metadata:'cache', render:'cache', cache:'cache', temporary:'temp', download:'partial',
  log:'log', dump:'log', package:'installer', large:'large', copy:'duplicate' };
const protect = /(?:^|\/)(?:~\$|[^/]*\.(?:key|pem|kdbx?|p12|pfx|jks|ovpn|cer|gpg|asc|sqlite3?|db|bak|backup|lock|lnk|url|symlink|webloc)$|id_(?:rsa|ed25519)|cookies$|login data$|secrets?\.|credentials?\.)/i;
const copyName = /(?:\(\d+\)|\bcopy(?: \d+)?|사본|복사본|복사)(?:\.[^.]+)?$/i;
function safeToConsider(entry) {
  const name = entry.file.name.toLowerCase();
  return ['thumbs.db','ehthumbs.db','ehthumbs_vista.db'].includes(name) ||
    (!protect.test(entry.path) && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(entry.path));
}

async function identical(a,b,signal) {
  const block = 512*1024;
  for (let start=0;start<a.size;start+=block) {
    signal?.throwIfAborted();
    const end = Math.min(start+block,a.size);
    const [x,y] = await Promise.all([a,b].map(async f=>new Uint8Array(await f.slice(start,end).arrayBuffer())));
    if (x.length!==end-start || x.length!==y.length) throw new Error('Short read');
    for (let j=0;j<x.length;j++) if (x[j]!==y[j]) return false;
  }
  return true;
}

// Only exact byte matches count. Records have disjoint categories. Never offer
// the retained file as a second candidate, even if it is also a large file.
export async function planCleanup(entries, options={}) {
  const {days,largeMB,enabled,now=Date.now(),signal,onProgress=()=>{}} = {...defaults,...options};
  const included = new Set(enabled);
  const duplicates = included.has('duplicate');
  const cutoff = now-Math.max(7,Number(days))*day;
  const limit = Math.max(1,Number(largeMB))*1e6;
  const groups = new Map(), rows = [], excluded = new Set();
  let recent=0, unchecked=0;
  signal?.throwIfAborted();
  for (const entry of entries) {
    const {file} = entry;
    if (!safeToConsider(entry) || !(file.lastModified>0) || !Number.isSafeInteger(file.size) || file.size<0) {
      excluded.add(entry); continue;
    }
    const code = rule(entry,limit), eligible = file.lastModified<=cutoff;
    if (!eligible) recent++;
    const row = {entry,file,path:entry.path,code,kind:category[code],eligible};
    if (duplicates && (!code || code==='large') && file.size>0) {
      if (!groups.has(file.size)) groups.set(file.size,[]);
      groups.get(file.size).push(row);
    }
    rows.push(row);
  }
  if (duplicates) {
    let remaining=1024*1024*1024, comparisons=25000;
    let steps=0;
    const pending = [...groups.values()].filter(group=>group.length>1 && group.some(r=>r.eligible));
    const total = pending.reduce((n,g)=>n+g.length,0);
    for (const group of pending) {
      // Prefer a newer protected file, then a name without a copy suffix.
      group.sort((a,b)=>Number(a.eligible)-Number(b.eligible) ||
        Number(copyName.test(a.path))-Number(copyName.test(b.path)) ||
        a.file.lastModified-b.file.lastModified || a.path.localeCompare(b.path));
      const keepers=[];
      for (const row of group) {
        signal?.throwIfAborted();
        if (++steps%25===0 || steps===total || row.file.size>1e6) {
          onProgress(steps,total);
          await new Promise(resolve=>setTimeout(resolve,0));
        }
        if (row.file.size>128*1024*1024 || remaining<2*row.file.size || keepers.length>=32) {
          if (row.eligible) unchecked++;
          continue;
        }
        let found=false;
        for (const other of keepers) {
          if (comparisons<=0 || remaining<row.file.size*2) { unchecked++; break; }
          comparisons--;
          remaining-=row.file.size*2;
          try {
            if (!await identical(row.file,other.file,signal)) continue;
            if (row.eligible) {
              row.code='copy'; row.kind='duplicate'; row.keep=other.path; row.keeper=other.entry;
              other.kind=null;
            }
            found=true;
            break;
          } catch (e) {
            if (signal?.aborted || e.name==='AbortError') throw e;
            unchecked++;
            break;
          }
        }
        if (!found) keepers.push(row);
      }
    }
  }
  signal?.throwIfAborted();
  const matches = rows.filter(row=>row.eligible && included.has(row.kind)).sort((a,b)=>b.file.size-a.file.size || a.path.localeCompare(b.path));
  return {rows:matches,bytes:sumBytes(entries),recent,protectedCount:excluded.size,excluded,unchecked};
}

// CSV is an explicit local export. Defend spreadsheet readers against formula-like names.
export function cleanerReport(headers,rows) {
  const cell = value=>{
    let s = String(value ?? '').replace(/[\r\n\t]/g,' ');
    if (/^\s*[=+\-@]/.test(s)) s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  return '\ufeff'+[headers,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
