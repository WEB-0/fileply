// Fileply's directory templates match both the directory structure and the
// generated file name. A profile can choose templates, never specify a command.
import {safePath} from './cleaner-storage.js';
import {sumBytes} from './cleaner-plan.js';

const formats = {
  http:/^(?:f_[\da-f]{6}|[\da-f]{16}_[01s])$/i,
  script:/^[\da-f]{16}_[01s]$/i,
  firefox:/^[\da-f]{40}$/i,
  shader:/^[\da-f][\da-f-]{7,96}\.(?:bin|cache|toc)$/i,
  diagnostic:/^.+\.(?:ips|crash)$/i,
  dump:/^.+\.dmp$/i,
  temporary:/^.+\.(?:tmp|temp)$/i,
  hang:/^.+\.(?:hang|spin|diag|cpu_resource|diskwrites_resource|wakeups_resource)$/i,
  errorTemp:/^WER[.\da-f-]{4,96}\.tmp(?:\.(?:dmp|hdmp|mdmp|xml|wer))?$/i,
  partial:/^.+\.(?:zip|7z|dmg|pkg|msi|msix|mp4|mov|webm)\.(?:crdownload|part|partial)$/i,
  compute:/^[\da-f]{12,64}(?:-[\da-f]{4,64})?\.(?:bin|nvbin)$/i,
  apple:/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i,
};
const electron = [
  ['Cache/Cache_Data','http'],['Code Cache/js','script'],['Code Cache/wasm','script'],
  ['ShaderCache','script'],['GrShaderCache','script'],['GraphiteDawnCache','script'],
  ['GPUCache','script'],['DawnGraphiteCache','script'],['DawnWebGPUCache','script'],
];
const templates = {
  electron,
  chromium:['@profile','User Data/@profile'].flatMap(profile=>
    electron.map(([suffix,format])=>[profile+'/'+suffix,format])),
  gecko:['Profiles/@firefox','@firefox'].flatMap(profile=>
    ['entries','doomed'].map(dir=>[profile+'/cache2/'+dir,'firefox'])),
  apple:[['fsCachedData','apple']],
};
const item=(id,family,name,roots,template,en=name)=>({id,family,name,en,roots,template});
const system=(id,name,en,roots,format)=>item(id,'system',name,roots,[['',format]],en);
const browser=(id,name,...roots)=>item(id,'browser',name,roots,'chromium');
const app=(id,name,roots,group='work')=>item(id,group,name,roots,'electron');
export const catalog = [
  system('temp','사용자 임시 파일','User temporary files',['Temp'],'temporary'),
  system('reports','macOS 진단 보고서','macOS diagnostics',['DiagnosticReports','Logs/DiagnosticReports'],'diagnostic'),
  system('process-reports','macOS 응답 지연·리소스 보고서','macOS hangs and resource reports',['DiagnosticReports','Logs/DiagnosticReports'],'hang'),
  item('retired','system','macOS 지난 진단 기록',['DiagnosticReports/Retired','Logs/DiagnosticReports/Retired'],[['','diagnostic'],['','hang']],'Archived macOS diagnostics'),
  system('wer','Windows 오류 보고 임시 파일','Windows error report staging',['WER/Temp'],'errorTemp'),
  system('downloads','미완료 다운로드','Incomplete downloads',['Downloads','다운로드'],'partial'),
  item('helpviewer','system','macOS 도움말',['com.apple.helpviewer'],'apple','macOS Help Viewer'),
  item('preferences','system','macOS 시스템 설정',['com.apple.systempreferences'],'apple','macOS System Settings'),
  system('dumps','Windows 오류 덤프','Windows crash dumps',['CrashDumps'],'dump'),
  system('directx','DirectX 셰이더','DirectX shaders',['D3DSCache'],'shader'),
  system('nvidia','NVIDIA 셰이더','NVIDIA shaders',['NVIDIA/DXCache','NVIDIA/GLCache','DXCache','GLCache'],'shader'),
  system('amd','AMD 셰이더','AMD shaders',['AMD/DxCache','AMD/GLCache','AMD/VkCache'],'shader'),
  system('amd-dxc','AMD DirectX 컴파일 캐시','AMD DirectX compiler cache',['AMD/DxcCache','DxcCache'],'shader'),
  system('compute','NVIDIA 연산 캐시','NVIDIA compute cache',['NVIDIA/ComputeCache','ComputeCache'],'compute'),
  browser('chrome-dev','Chrome Dev','Chrome Dev','Google/Chrome Dev'),
  browser('edge-dev','Edge Dev','Edge Dev','Microsoft/Edge Dev','Microsoft Edge Dev'),
  browser('edge-canary','Edge Canary','Edge SxS','Microsoft/Edge SxS','Microsoft Edge Canary'),
  browser('brave-beta','Brave Beta','Brave-Browser-Beta','BraveSoftware/Brave-Browser-Beta'),
  browser('brave-nightly','Brave Nightly','Brave-Browser-Nightly','BraveSoftware/Brave-Browser-Nightly'),
  browser('vivaldi-snapshot','Vivaldi Snapshot','Vivaldi Snapshot'),
  browser('chrome','Google Chrome','Chrome','Google/Chrome'),
  browser('chrome-beta','Chrome Beta','Chrome Beta','Google/Chrome Beta'),
  browser('chrome-canary','Chrome Canary','Chrome Canary','Chrome SxS','Google/Chrome SxS','Google/Chrome Canary'),
  browser('edge','Microsoft Edge','Edge','Microsoft/Edge','Microsoft Edge'),
  browser('edge-beta','Edge Beta','Edge Beta','Microsoft/Edge Beta','Microsoft Edge Beta'),
  browser('brave','Brave','Brave-Browser','BraveSoftware/Brave-Browser'),
  browser('chromium','Chromium','Chromium'),
  browser('vivaldi','Vivaldi','Vivaldi'),
  browser('whale','NAVER Whale','Whale','Naver/Naver Whale','Naver Whale'),
  item('safari','browser','Safari',['com.apple.Safari'],'apple'),
  item('opera','browser','Opera',['Opera Stable','Opera Software/Opera Stable'],'electron'),
  item('opera-gx','browser','Opera GX',['Opera GX Stable','Opera Software/Opera GX Stable'],'electron'),
  item('firefox','browser','Firefox',['Firefox','Mozilla/Firefox'],'gecko'),
  item('waterfox','browser','Waterfox',['Waterfox'],'gecko'),
  item('librewolf','browser','LibreWolf',['LibreWolf'],'gecko'),
  item('preview','work','미리보기',['com.apple.Preview'],'apple','Preview'),
  item('thunderbird','work','Thunderbird',['Thunderbird'],'gecko'),
  app('slack','Slack',['Slack','com.tinyspeck.slackmacgap']),
  app('discord','Discord',['Discord','discordcanary','discordptb']),
  app('teams','Microsoft Teams',['Teams','Microsoft/Teams']),
  app('notion','Notion',['Notion']),
  app('figma','Figma',['Figma']),
  app('logseq','Logseq',['Logseq']),
  app('trello','Trello',['Trello']),
  app('asana','Asana',['Asana']),
  app('typora','Typora',['Typora']),
  app('obsidian','Obsidian',['Obsidian']),
  app('element','Element',['Element']),
  app('mattermost','Mattermost',['Mattermost']),
  app('rocketchat','Rocket.Chat',['Rocket.Chat']),
  app('joplin','Joplin',['Joplin']),
  app('todoist','Todoist',['Todoist']),
  app('simplenote','Simplenote',['Simplenote']),
  app('gitkraken','GitKraken',['GitKraken'],'dev'),
  app('hyper','Hyper',['Hyper'],'dev'),
  app('signal','Signal',['Signal']),
  app('zoom','Zoom',['Zoom','us.zoom.xos']),
  app('code','Visual Studio Code',['Code','Code - Insiders'],'dev'),
  app('cursor','Cursor',['Cursor'],'dev'),
  app('codium','VSCodium',['VSCodium'],'dev'),
  app('windsurf','Windsurf',['Windsurf'],'dev'),
  app('insomnia','Insomnia',['Insomnia'],'dev'),
  app('postman','Postman',['Postman'],'dev'),
  app('github','GitHub Desktop',['GitHub Desktop','GitHubDesktop'],'dev'),
  app('docker','Docker Desktop',['Docker Desktop'],'dev'),
  item('xcode','dev','Xcode',['com.apple.dt.Xcode'],'apple'),
  item('appstore','work','Mac App Store',['com.apple.appstore'],'apple'),
].map(rule=>({...rule,minDays:['reports','process-reports','retired','wer','downloads','dumps'].includes(rule.id)?30:7}));

const norm=s=>s.normalize('NFC').toLowerCase();
export const defaultProfile=()=>({version:1,days:30,ids:catalog.map(r=>r.id),custom:[]});
export function ruleList(profile) {
  return [...catalog,...profile.custom.map((name,index)=>({
    ...app('custom-'+index,name,[name],'custom'),minDays:7
  }))];
}

// Allow only a single app directory name and a built-in Electron layout.
// No user-provided regular expressions, wildcards, absolute paths or extensions.
export function parseProfile(raw) {
  const invalid=()=>{throw new Error('Invalid Fileply cleanup profile');};
  if (typeof raw!=='string' || raw.length>16384) invalid();
  const data=JSON.parse(raw);
  if (!data || data.version!==1 || Object.keys(data).some(k=>!['version','ids','days','custom'].includes(k)) ||
      ![7,14,30,60,90,180].includes(data.days) || !Array.isArray(data.ids) || !data.ids.length ||
      !Array.isArray(data.custom) || data.custom.length>16) invalid();
  const names=new Set(catalog.flatMap(r=>r.roots.flatMap(root=>root.split('/').map(norm))));
  for (const name of data.custom) {
    if (typeof name!=='string' || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,55}$/u.test(name) ||
        !safePath(name+'/file') || names.has(norm(name))) invalid();
    names.add(norm(name));
  }
  const valid=new Set(ruleList(data).map(rule=>rule.id));
  if (data.ids.some(id=>!valid.has(id)) || new Set(data.ids).size!==data.ids.length) invalid();
  return {version:1,days:data.days,ids:[...data.ids],custom:[...data.custom]};
}

export function pathsFor(rule) {
  const suffixes=typeof rule.template==='string' ? templates[rule.template] : rule.template;
  return rule.roots.flatMap(root=>suffixes.map(([suffix,format])=>
    ({folder:suffix?root+'/'+suffix:root,format})));
}

const segments = {
  '@profile':/^(?:default|profile [0-9]{1,5})$/,
  '@firefox':/^[a-z0-9][a-z0-9._-]{1,99}$/,
};
function node() { return {children:new Map(),matches:[]}; }
function child(parent,part) {
  if (!parent.children.has(part)) parent.children.set(part,node());
  return parent.children.get(part);
}
function descend(parent,segment) {
  if (!parent) return;
  const key=norm(segment);
  if (key.startsWith('@')) return;
  return parent.children.get(key) || (segments['@profile'].test(key) && parent.children.get('@profile')) ||
    (segments['@firefox'].test(key) && parent.children.get('@firefox')) || undefined;
}

// A restricted traversal can start from either an app folder or its parent.
// This also handles read-only file inputs, where the root is omitted from paths.
export function cacheMatcher(rootName,profile) {
  const tree=node(), selected=new Set(profile.ids);
  for (const rule of ruleList(profile)) {
    if (!selected.has(rule.id)) continue;
    for (const {folder,format} of pathsFor(rule)) {
      let start=tree;
      for (const part of norm(folder).split('/')) start=child(start,part);
      start.matches.push({rule,format});
    }
  }
  const rooted=tree.children.get(norm(rootName || ''));
  function match(path,directory=false) {
    if (typeof path!=='string' || !safePath(directory ? path+'/probe' : path)) return;
    const parts=path.split('/'), name=directory ? '' : parts.pop();
    let nested=rooted, flat=rooted ? undefined : tree;
    for (const part of parts) {
      nested=descend(nested,part);
      flat=descend(flat,part);
      if (!nested && !flat) return;
    }
    if (directory) return !!(nested || flat);
    if (!name.startsWith('~$')) return (nested || flat)?.matches.find(m=>formats[m.format].test(name));
  }
  return match;
}

export function cachePlan(entries,match,days,now=Date.now()) {
  const rows=[], excluded=new Set();
  let recent=0;
  for (const entry of entries) {
    const {path,file}=entry;
    const found=match(path);
    if (!found || path.split('/').at(-1)!==file.name || !Number.isSafeInteger(file.size) ||
        file.size<=0 || !(file.lastModified>0)) { excluded.add(entry);continue; }
    const {rule,format}=found;
    const age=Math.max(rule.minDays,days);
    if (file.lastModified>now-86400000*age) { recent++; continue; }
    rows.push({entry,path,file,code:format,kind:rule.id,rule,age});
  }
  rows.sort((a,b)=>b.file.size-a.file.size || a.path.localeCompare(b.path));
  return {rows,bytes:sumBytes(entries),recent,excluded,protectedCount:excluded.size,unchecked:0};
}

// A measurement has no write capabilities. Keep the exact set of eligible
// paths from that snapshot to constrain a separate, fresh directory scan.
export function reviewSnapshot(rows,prefix) {
  const paths=new Map(), folders=new Set();
  for (const {path,file} of rows) {
    if (!path.startsWith(prefix)) continue;
    paths.set(path,{size:file.size,modified:file.lastModified});
    for (let i=path.indexOf('/');i>=0;i=path.indexOf('/',i+1)) folders.add(path.slice(0,i));
  }
  return {
    prefix,
    accept:(path,directory)=>directory ? folders.has(path) : paths.has(path),
    unchanged:({path,file})=>{
      const seen=paths.get(path);
      return seen && seen.size===file.size && seen.modified===file.lastModified;
    },
    count:paths.size,
  };
}

// Compute folder totals from metadata only, with no additional file reads.
export function folderUsage(entries,prefix='') {
  const groups=new Map(), files=[];
  let total=0;
  for (const {path,file} of entries) {
    if (!path.startsWith(prefix)) continue;
    const child=path.slice(prefix.length), at=child.indexOf('/');
    total+=file.size;
    if (at===-1) { files.push({name:child,size:file.size,count:1,path}); continue; }
    const name=child.slice(0,at);
    if (!groups.has(name)) groups.set(name,{name,path:prefix+name+'/',count:0,size:0,folder:true});
    const folder=groups.get(name);
    folder.size+=file.size;
    folder.count++;
  }
  const rows=[...groups.values(),...files].sort((a,b)=>b.size-a.size || a.name.localeCompare(b.name));
  return {rows,total,count:rows.reduce((n,row)=>n+row.count,0)};
}
