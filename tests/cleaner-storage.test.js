// A memory-only directory graph. No user file-system API or absolute paths.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HOLDING,scanDirectory,holdFiles,restoreFiles,purgeHeld,safePath} from '../js/core/cleaner-storage.js';

const missing = () => { throw new DOMException('Not found','NotFoundError'); };
class Handle {
  constructor(parent,name,kind) {
    Object.assign(this,{parent,name,kind});
    this.root = parent?.root || this;
    parent?.children.set(name,this);
  }
  async isSameEntry(other) { return other===this; }
}
class MemoryFile extends Handle {
  constructor(parent,name,data='') {
    super(parent,name,'file');
    this.data = new File([data],name);
  }
  async getFile() { return this.data; }
  async createWritable() {
    const parts = [];
    return {
      write:async chunk=>{parts.push(chunk);this.root.afterWrite?.(this);},
      close:async()=>{
        this.data = new File(parts,this.name);
        this.root.afterClose?.(this);
      },
      abort:async()=>{this.root.aborted=true;},
    };
  }
}
class Directory extends Handle {
  constructor(name='Temporary test data',parent=null) {
    super(parent,name,'directory');
    this.children = new Map();
    this.removed = [];
  }
  add(name,data) { return new MemoryFile(this,name,data); }
  sub(name) { return new Directory(name,this); }
  async *values() { yield* this.children.values(); }
  async resolve(other) {
    const path = [];
    while(other!==this) {
      if (!other.parent || other.parent.children.get(other.name)!==other) return null;
      path.unshift(other.name);
      other = other.parent;
    }
    return path;
  }
  async getDirectoryHandle(name,{create}={}) {
    const h = this.children.get(name);
    if (h && h.kind!=='directory') throw new DOMException('','TypeMismatchError');
    return h || (create ? this.sub(name) : missing());
  }
  async getFileHandle(name,{create}={}) {
    const h = this.children.get(name);
    if (h && h.kind!=='file') throw new DOMException('','TypeMismatchError');
    return h || (create ? this.add(name) : missing());
  }
  async removeEntry(name,opts) {
    assert.ok(!opts?.recursive);
    assert.equal(this.children.get(name).kind,'file');
    this.root.removed.push(name);
    this.children.delete(name);
  }
  find(path) { return path.split('/').reduce((node,key)=>node.children.get(key),this); }
}
function fake() {
  const root = new Directory();
  root.sub('spread').add('report.tmp','original test content');
  return root;
}
async function holdFirst(root) {
  const {entries} = await scanDirectory(root);
  const result = await holdFiles(root,[entries[0]]);
  assert.deepEqual(result.moved,[entries[0]]);
  return (await scanDirectory(root)).held[0];
}

test('scanner excludes special paths, hidden data, links and repositories',async()=>{
  for (const path of ['../Other/report.tmp','a/..','a/.ssh/key','a/b:foo','/a','a//b','a\\b','a/.env',
    'a/passwords.csv','node_modules/index.tmp','OneDrive - School/a','Backups/x','Windows/temp/x',
    'a/CON.txt','file.lnk','Fileply 보관함/temp.tmp','FileHistory/old.tmp','WindowsImageBackup/a']) {
    assert.equal(safePath(path),false,path);
  }
  assert.equal(safePath('학생/자료/.DS_Store'),true);
  const root = fake();
  root.add('shortcut.tmp').isSymbolicLink = ()=>true;
  root.sub('project').sub('.git');
  root.find('project').add('project.tmp');
  root.sub('.private').add('secret.tmp');
  root.sub(HOLDING).sub('forged').add('unmarked.tmp');
  root.sub('link').isSymlink = true;
  root.find('link').add('x.tmp');
  const scan = await scanDirectory(root);
  assert.deepEqual(scan.entries.map(x=>x.path),['spread/report.tmp']);
  assert.equal(scan.held.length,0);
  assert.ok(scan.skipped>=5);
  await assert.rejects(scanDirectory(new Directory('System')),{name:'SecurityError'});
});

test('scanner has a depth cap, a total entry limit and cancellation',async()=>{
  const root = fake();
  let deep = root;
  for(let i=0;i<26;i++) deep = deep.sub('next');
  deep.add('out.tmp');
  const scan = await scanDirectory(root);
  assert.equal(scan.limited,true);
  assert.equal(scan.entries.length,1);
  const wide = new Directory();
  wide.values=async function*(){ for(let i=0;i<22000;i++) yield {kind:'symlink',name:String(i)}; };
  assert.equal((await scanDirectory(wide)).limited,true);
  const ctrl = new AbortController();
  await assert.rejects(scanDirectory(wide,{signal:ctrl.signal,onProgress:()=>ctrl.abort()}),{name:'AbortError'});
});

test('verified copies preserve nested names, empty files and multi-block binary content',async()=>{
  const root = fake();
  const bytes = new Uint8Array(2097160);
  bytes[0]=17; bytes[2097152]=244;
  root.sub('한글').add('공백 1.tmp',bytes);
  root.add('empty.tmp');
  const {entries} = await scanDirectory(root);
  const progress = [];
  const {moved,failed} = await holdFiles(root,entries,{onProgress:(a,b)=>progress.push([a,b])});
  assert.deepEqual(progress,[[1,3],[2,3],[3,3]]);
  assert.deepEqual(moved,entries);
  assert.deepEqual(failed,[]);
  const scan = await scanDirectory(root);
  assert.equal(scan.entries.length,0);
  assert.equal(scan.held.length,3);
  assert.ok(scan.held.every(o=>o.canPurge));
  assert.equal(new Set(scan.held.map(o=>o.batch)).size,1);
  assert.equal((await restoreFiles(root,scan.held)).moved.length,3);
  assert.equal((await scanDirectory(root)).held.length,0);
  assert.equal(await root.find('spread/report.tmp').data.text(),'original test content');
  assert.deepEqual(new Uint8Array(await root.find('한글/공백 1.tmp').data.arrayBuffer()),bytes);
  assert.equal(root.find('empty.tmp').data.size,0);
});

test('restore never overwrites an existing file, including empty files or folders',async()=>{
  const root = fake(), item = await holdFirst(root);
  const folder = root.find('spread');
  for(const conflict of [()=>folder.add('report.tmp',''),()=>folder.add('report.tmp','new'),()=>folder.sub('report.tmp')]) {
    const existing = conflict();
    assert.equal((await restoreFiles(root,[item])).failed[0].reason,'exists');
    assert.equal(root.find(item.path),existing);
  }
  assert.equal((await scanDirectory(root)).held.length,1);
});

test('only authentic selected entries can move, and only receipts from this session can purge',async()=>{
  const root = fake(), other = fake(), {entries} = await scanDirectory(root);
  assert.equal((await purgeHeld(root,entries)).failed[0].reason,'invalid');
  assert.equal((await holdFiles(other,entries)).failed[0].reason,'invalid');
  assert.equal((await holdFiles(root,[{...entries[0],path:'other.tmp'}])).failed[0].reason,'invalid');
  assert.deepEqual(root.removed,[]);
  const item = await holdFirst(root);
  assert.ok(item.canPurge);
  assert.equal((await purgeHeld(root,[{...item}])).failed[0].reason,'invalid');
  const fresh = await import('../js/core/cleaner-storage.js?new-session');
  const old = (await fresh.scanDirectory(root)).held[0];
  assert.equal(old.canPurge,false);
  assert.equal((await fresh.purgeHeld(root,[old])).failed[0].reason,'invalid');
  const result = await purgeHeld(root,[item]);
  assert.deepEqual(result.moved,[item]);
  assert.deepEqual((await scanDirectory(root)).held,[]);
  assert.equal((await purgeHeld(root,[item])).failed[0].reason,'invalid');
  assert.equal(root.removed.filter(name=>name==='report.tmp').length,2);
  assert.equal(root.removed.length,3); // includes the removed internal marker
});

test('purge refuses changed contents even under matching filename, size and modification time',async()=>{
  const root = fake(), item = await holdFirst(root);
  const live = root.find([HOLDING,item.batch,item.path].join('/'));
  live.data = new File(['x'.repeat(item.file.size)],item.file.name,{lastModified:item.file.lastModified});
  const result = await purgeHeld(root,[item]);
  assert.equal(result.failed[0].reason,'changed');
  assert.equal(root.removed.length,1);
});

test('copy errors, verification failure, replacement and cancellation leave the source in place',async()=>{
  for (const reason of ['verify','permission','changed','cancel']) {
    const root = fake(), ctrl = new AbortController();
    const {entries} = await scanDirectory(root);
    root.afterWrite = ()=>{
      if(reason==='permission') throw new DOMException('Denied','NotAllowedError');
      if(reason==='cancel') ctrl.abort();
    };
    root.afterClose = handle=>{
      if(reason==='verify') handle.data = new File(['x'.repeat(handle.data.size)],handle.name);
      if(reason==='changed') root.find('spread').add('report.tmp','a replacement');
    };
    const result = await holdFiles(root,entries,{signal:ctrl.signal});
    assert.equal(result.moved.length,0);
    assert.ok(root.find('spread/report.tmp'));
    assert.deepEqual((await scanDirectory(root)).held,[]);
    if(reason==='cancel') {
      assert.ok(result.cancelled);
      assert.ok(root.aborted);
    } else assert.equal(result.failed[0].reason,reason);
  }
});

test('cancelled restore drops only the untouched placeholder, then allows a retry',async()=>{
  const root = fake(), item = await holdFirst(root);
  const ctrl = new AbortController();
  root.afterWrite = ()=>ctrl.abort();
  const result = await restoreFiles(root,[item],{signal:ctrl.signal});
  assert.equal(result.cancelled,true);
  assert.equal(root.find(item.path),undefined);
  assert.equal((await scanDirectory(root)).held.length,1);
  root.afterWrite = null;
  assert.equal((await restoreFiles(root,[item])).moved.length,1);
  assert.equal(await root.find(item.path).data.text(),'original test content');
});

test('unknown files within a Fileply batch cannot be selected or restored',async()=>{
  const root = fake(), item = await holdFirst(root);
  const parent = root.find(HOLDING+'/'+item.batch);
  parent.add('incomplete.tmp');
  parent.add('not-marked.tmp','other content');
  const second = await import('../js/core/cleaner-storage.js?new-session');
  const {held} = await second.scanDirectory(root);
  assert.deepEqual(held.map(o=>o.path),['spread/report.tmp']);
  assert.equal(held[0].canPurge,false);
  assert.equal((await second.restoreFiles(root,held)).moved.length,1);
  assert.equal(await root.find('spread/report.tmp').data.text(),'original test content');
  assert.equal(await parent.find('not-marked.tmp').data.text(),'other content');
});

test('changed payload is blocked before a restore destination can be created',async()=>{
  const root = fake(), item = await holdFirst(root);
  const stored = root.find(HOLDING+'/'+item.batch+'/'+item.path);
  stored.data = new File(['other content'.padEnd(item.file.size)],'report.tmp',{lastModified:item.file.lastModified});
  const second = await import('../js/core/cleaner-storage.js?new-session');
  const {held} = await second.scanDirectory(root);
  assert.equal((await second.restoreFiles(root,held)).failed[0].reason,'changed');
  assert.equal(root.find(item.path),undefined);
});

test('a large folder cannot crowd recently held files out of the next review',async()=>{
  const root = fake(), item = await holdFirst(root);
  root.values=async function*(){ for(let i=0;i<21000;i++) yield {kind:'symlink',name:String(i)}; };
  const scan = await scanDirectory(root);
  assert.equal(scan.limited,true);
  assert.equal(scan.held[0].path,item.path);
  assert.equal(scan.held[0].canPurge,true);
  await assert.rejects(scanDirectory(root.find(HOLDING+'/'+item.batch)),{name:'SecurityError'});
});

test('duplicates require an intact keeper both on hold and on permanent removal, never on restore',async()=>{
  const root = new Directory();
  const first = root.add('original.txt','abc');
  root.add('original (1).txt','abc');
  const {entries:[keeper,copy]} = await scanDirectory(root);
  const keepers = new Map([[copy,keeper]]);
  const changed = new File(['xyz'],keeper.file.name,{lastModified:keeper.file.lastModified});
  first.data = changed;
  assert.equal((await holdFiles(root,[copy],{keepers})).failed[0].reason,'keeper');
  assert.deepEqual(root.removed,[]);
  first.data = keeper.file;
  assert.equal((await holdFiles(root,[copy],{keepers})).moved.length,1);
  const {held} = await scanDirectory(root);
  first.data = changed;
  assert.equal((await purgeHeld(root,held)).failed[0].reason,'keeper');
  root.children.delete('original.txt');
  assert.equal((await purgeHeld(root,held)).failed[0].reason,'keeper');
  assert.equal((await restoreFiles(root,held)).moved.length,1);
  assert.equal(await root.find(copy.path).data.text(),'abc');
});

test('an incomplete directory must not expose candidates before a late repository marker',async()=>{
  const root = fake();
  const ticket = root.add('first.tmp','pending');
  root.values=async function*(){
    yield ticket;
    for (let i=0;i<19999;i++) yield {kind:'symlink',name:String(i)};
    yield {kind:'directory',name:'.git'};
  };
  const report = await scanDirectory(root);
  assert.ok(report.limited);
  assert.deepEqual(report.entries,[]);
  assert.ok(!safePath('LocalVersionArchive/private.tmp'));
});

test('disk inventory cannot read holding markers or grant cleanup authority',async()=>{
  const root = fake();
  await holdFirst(root);
  root.find(HOLDING).values=async function*(){assert.fail('must not traverse the holding folder');};
  root.add('pending.tmp','review only');
  const scan=await scanDirectory(root,{measureOnly:true});
  assert.deepEqual(scan.held,[]);
  assert.equal(scan.skipped,0);
  assert.equal(scan.entries.length,1);
  assert.equal((await holdFiles(root,scan.entries)).failed[0].reason,'invalid');
});

test('new project markers and parent links block moves and restores, even mid-copy',async()=>{
  for(const type of ['file','dir','link','during']) {
    const root=fake(), {entries}=await scanDirectory(root), dir=root.find('spread');
    if(type==='file') root.add('.git','gitdir: elsewhere');
    if(type==='dir') dir.sub('.svn');
    if(type==='link') dir.isSymlink=true;
    if(type==='during') root.afterWrite=()=>dir.sub('.hg');
    const result=await holdFiles(root,entries);
    assert.equal(result.moved.length,0);
    assert.equal(result.failed[0].reason,'changed');
    assert.equal(root.find('spread/report.tmp').data.size,entries[0].file.size);
    assert.equal((await scanDirectory(root)).held.length,0);
  }
  const root=fake(), held=await holdFirst(root);
  root.find('spread').add('.git','worktree');
  assert.equal((await restoreFiles(root,[held])).moved.length,0);
  assert.equal(root.find('spread/report.tmp'),undefined);
  assert.equal((await scanDirectory(root)).held.length,1);
});

test('automatic launch paths and executable payloads are not eligible for transfer',()=>{
  for (const path of ['LaunchAgents/agent.plist','Startup/cache.tmp','Start Menu/old.tmp',
    'LaunchDaemons/f_001122','Setup.exe','x/shortcut.cmd','x/run.sh','installer.ps1','autorun.inf'])
    assert.equal(safePath(path),false,path);
});

test('an unfinished download stays recoverable even if a stale UI attempts purge',async()=>{
  const root = new Directory('Downloads');
  root.add('setup.pkg.part','fragment');
  const held=await holdFirst(root);
  assert.equal(held.canPurge,false);
  held.canPurge=true;
  assert.equal((await purgeHeld(root,[held])).moved.length,0);
  assert.equal((await restoreFiles(root,[held])).moved.length,1);
});

test('short reads never authorize removing the source',async()=>{
  const root=fake(), {entries}=await scanDirectory(root);
  entries[0].file.slice=()=>new Blob(['']);
  const result=await holdFiles(root,entries);
  assert.equal(result.moved.length,0);
  assert.equal(await root.find('spread/report.tmp').data.text(),'original test content');
});

test('late same-size changes during marker creation leave the live source in place',async()=>{
  const root=fake(), {entries}=await scanDirectory(root);
  const original=entries[0].file, changed='a'.repeat(original.size);
  root.afterClose=handle=>{
    if (handle.parent.name==='.fileply-ready') {
      root.find('spread/report.tmp').data=new File([changed],original.name,{lastModified:original.lastModified});
    }
  };
  const result=await holdFiles(root,entries);
  assert.equal(result.moved.length,0);
  assert.equal(await root.find('spread/report.tmp').data.text(),changed);
  assert.equal((await scanDirectory(root)).held.length,0);
});
