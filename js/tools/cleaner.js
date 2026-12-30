import { h, fill, icon, toast, modal } from '../core/dom.js';
import { fmtBytes, download, describeError, UserError } from '../core/files.js';
import { zipFolderEntries } from '../core/disk-zip.js';
import { kinds, defaults, planCleanup, sumBytes, cleanerReport } from '../core/cleaner-plan.js';
import { safePath, scanDirectory, holdFiles, restoreFiles, purgeHeld } from '../core/cleaner-storage.js';
import { cacheMatcher, cachePlan, reviewSnapshot, defaultProfile } from '../core/cleaner-catalog.js';
import { appGroups, appStart, appExamples, appOptions, cacheReason, diskExamples, diskStart,
  loadProfile, scopeTabs, usageView, activityLog } from './_cleaner-scopes.js';
import { button, t, text, count, groups as basicGroups, reasons, labels, problems, settings, confirmAction, examples } from './_cleaner-view.js';

const number = new Intl.NumberFormat();
const includes = (value,needle)=>value.normalize('NFC').toLowerCase().includes(needle.normalize('NFC').toLowerCase());
const fileDate = f => new Date(f.lastModified).toLocaleDateString(undefined,{year:'numeric',month:'2-digit',day:'2-digit'});
const transfers = {hold:holdFiles,restore:restoreFiles,purge:purgeHeld};
const quick = row=>row.rule ? ['http','apple','script','firefox','shader','compute'].includes(row.code) : ['cache','temp'].includes(row.kind);
const pageSize = 40;
const summary = rows=>count(rows.length)+' · '+fmtBytes(sumBytes(rows));
const pathOf = row=>row.entry.batch ? row.entry.batch+' / '+row.path : row.path;

export default {
  help:[
    t('컴퓨터 전체 분석과 정리는 Mac·Windows 앱에서 시작하세요. 웹에서는 폴더 사용량을 분석하고 해당 위치의 정리 후보를 검토할 수 있습니다.',
      'Use the Mac or Windows desktop app for computer cleanup. In a browser, measure a folder and review its cleanup candidates.'),
    t('시스템·앱 캐시에서는 사용자 캐시 폴더나 개별 앱 폴더를 고르세요. 웹은 실행 중인 앱을 확인할 수 없으므로 먼저 앱을 종료하세요.',
      'For system and app caches, select a user cache folder or app folder. Close the app first. The browser cannot detect running apps.'),
    t('웹에서는 사용자가 고른 폴더와 하위 폴더만 검사합니다. 파일과 폴더를 합쳐 최대 20,000개, 깊이 24단계까지 확인합니다.',
      'Only the folder you pick and its descendants are scanned, up to 20,000 items and 24 folder levels.'),
    t('목록에서 위치와 사유를 확인한 뒤 원하는 항목만 고르세요. 보관함으로 옮기는 동안 같은 폴더의 파일을 다른 앱에서 수정하지 마세요.',
      'Review paths and reasons before selecting. Do not modify the files in another app during a move.'),
    t('보관함에서 복원하거나, 이번에 옮긴 파일을 다시 선택하고 확인 문구를 입력해 삭제할 수 있습니다.',
      'Restore held files or select items moved in this session and type the confirmation to delete them.'),
    t('폴더 쓰기를 지원하지 않는 환경에서는 검사한 파일 목록과 남길 파일을 내보낼 수 있습니다.',
      'Without folder write access, export a report and a copy of the files you want to keep.'),
  ],
  mount(host,ctx) {
    // Do not trigger external font subset requests from displayed local paths.
    const webFont=document.getElementById('fileply-web-font');
    if (webFont && !webFont.disabled) {
      webFont.disabled=true;
      ctx.onCleanup(()=>{webFont.disabled=false;});
    }
    let options={...defaults}, job, state, selected=new Set(), tab='all', query='', order='size', page=0;
    let currentDialog, lastResult;
    // Deep links only choose the initial view. They can't grant access or start a scan.
    const requested=new URL(location.href).searchParams.get('cleanup');
    let scope=!ctx.initialFiles?.length && ['apps','disk'].includes(requested) ? requested : 'folder';
    let profile=loadProfile(), groups=basicGroups;
    const apps=()=>scope==='apps' || !!state?.review;
    const history=[];
    const records=()=>history.length ? button(t('작업 기록','Activity'),()=>{
      currentDialog=activityLog(history);
    },'cl-history','list'):null;
    const root = h('section',{class:'cl-room'});
    const folderInput = h('input',{type:'file',multiple:true,hidden:true});
    folderInput.setAttribute('webkitdirectory','');
    const fileInput = h('input',{type:'file',multiple:true,hidden:true});
    host.append(root,folderInput,fileInput);
    const cancel = ()=>job?.abort();
    const unload = e=>{if (job) { e.preventDefault(); e.returnValue=''; }};
    addEventListener('beforeunload',unload);
    ctx.isBusy = ()=>!!job;
    ctx.onCleanup(()=>{cancel();currentDialog?.close(null);removeEventListener('beforeunload',unload);});
    const canPick = typeof window.showDirectoryPicker==='function';
    const more = ()=>apps() ? button(t('앱별 규칙','App rules'),configure,'cl-options','sliders') : button(t('검사 기준','Scan rules')+
      (options.enabled.length<kinds.length?' · '+options.enabled.length+'/'+kinds.length:''),configure,'cl-options','sliders');
    const pick = ()=>button(scope==='disk'?t('폴더 용량 분석','Measure a folder'):t('폴더 선택','Choose folder'),choose,'btn-primary cl-choose','files');
    const readOnly = ()=>button(t('읽기 전용으로 열기','Open read-only'),()=>folderInput.click(),'cl-readonly');
    const fileButton = ()=>button(t('파일 선택','Choose files'),()=>fileInput.click(),'cl-files');
    function initial() {
      state=null;
      lastResult=null;
      selected.clear();
      const nav=scopeTabs(scope,key=>{scope=key;initial();});
      if (history.length) nav.append(records());
      const sample=button(t('예시로 체험','Try an example'),demo,'cl-demo','spark');
      if (apps()) return fill(root,nav,appStart(profile,pick(),sample,more(),canPick?readOnly():null));
      if (scope==='disk') return fill(root,nav,diskStart(pick(),sample));
      const rule = (symbol,title,keys,description)=>{
        const active=keys.filter(key=>options.enabled.includes(key));
        const detail=!active.length ? t('검사에서 제외','Excluded from scan') :
          active.length===keys.length ? description : active.map(key=>groups[key][0]).join(' · ');
        return h('div',{class:'cl-intro-item'+(active.length?'':' cl-off')},icon(symbol),
          h('div',null,h('strong',null,title),h('p',null,detail)));
      };
      fill(root,nav,
        h('div',{class:'cl-front'},
          h('div',{class:'cl-front-copy'},h('div',{class:'cl-kicker'},icon('shield'),t('이 기기에서 검사','On-device scan')),
            h('h2',null,t('어떤 파일이 공간을 차지할까요?','What takes up space?')),
            h('p',null,t('마지막 수정 후 '+options.days+'일 이상 지난 파일 중 정리 후보를 보여 드립니다. 검사만으로는 파일이 바뀌지 않습니다.',
              'Review cleanup candidates last modified at least '+options.days+' days ago. Scanning leaves every file in place.')),
            h('div',{class:'cl-front-actions'},pick(),fileButton(),sample)),
          h('div',{class:'cl-visual','aria-hidden':'true'},h('i'),h('i'),h('div',null,icon('eraseDisk')))),
        h('div',{class:'cl-intro-head'},h('h3',null,t('검사 항목','Scan categories')),more()),
        h('div',{class:'cl-intro'},
          rule('layers',t('캐시와 임시 파일','Caches & temporary files'),['cache','temp'],options.days+t('일 이상 지난 미리보기와 작업 잔여 파일','+ days old · previews and work files')),
          rule('download',t('다운로드와 기록','Downloads & logs'),['installer','partial','log'],t('설치 파일, 중단된 다운로드, 오류 로그','Installers, interrupted downloads and error logs')),
          rule('copy',t('중복과 대용량','Copies & large files'),['duplicate','large'],t('내용 대조 · ','Byte comparison · ')+options.largeMB+t(' MB 이상',' MB and larger'))),
        h('div',{class:'cl-note'},icon('info'),h('span',null,t('웹은 선택한 폴더만 검사합니다. 쓰기 권한이 없으면 보고서와 정리본 ZIP을 받을 수 있습니다.',
          'The web tool scans only your selection. Without write access, export a report and a ZIP copy.')),
          canPick ? readOnly():null));
    }

    async function withJob(title,work) {
      if (job || !ctx.active) return;
      const controller = job = new AbortController();
      const progress = h('progress',{max:1}), titleBox=h('h3',null,title), label=h('p',null,'');
      const stop = button(t('중지','Stop'),()=>{cancel();stop.disabled=true;},'cl-stop');
      fill(root,h('div',{class:'cl-wait',role:'status'},icon('scan'),titleBox,progress,label,stop));
      let last=0;
      function update(done,total,stage) {
        if (stage) titleBox.textContent=stage;
        if (performance.now()-last<80 && done!==total && done) return;
        last=performance.now();
        if (total) progress.value=done/total;
        else progress.removeAttribute('value');
        label.textContent=total ? number.format(done)+' / '+number.format(total) : done ? count(done) : '';
      }
      try { await work(controller.signal,update); }
      catch (e) {
        if (ctx.active && e.name!=='AbortError') {
          const message = e.name==='SecurityError' ? t('보호된 위치입니다. 일반 자료 폴더를 선택하세요.','Choose an ordinary data folder outside protected locations.') :
            e.name==='NotAllowedError' ? t('폴더 권한을 확인하거나 읽기 전용으로 열어 주세요.','Check folder permissions or open read-only.') : describeError(e);
          toast(message,'error',6000);
        }
      } finally {
        job=null;
        if (ctx.active) state ? render() : initial();
      }
    }
    async function analyze(next,signal,update) {
      const catalog=scope==='disk'||scope==='apps';
      const match=catalog?cacheMatcher(next.name,profile):null;
      if (next.handle) {
        const result=await scanDirectory(next.handle,{signal,onProgress:update,accept:next.review?.accept || (scope==='apps'?match:null),
          measureOnly:scope==='disk' && !next.review});
        Object.assign(next,result);
      }
      signal.throwIfAborted();
      update(0,null,t('정리 후보 확인 중','Reviewing candidates'));
      const reviewed=next.review ? next.entries.filter(next.review.unchanged) : next.entries;
      const recoverable=next.review ? next.held.filter(e=>e.path.startsWith(next.review.prefix)) : next.held;
      const plan=catalog ? cachePlan(reviewed,match,profile.days) : await planCleanup(next.entries,{...options,signal,
        onProgress:(n,total)=>update(n,total,t('중복 파일 대조 중','Comparing file contents'))});
      signal.throwIfAborted();
      groups=catalog?{...basicGroups,...appGroups(profile)}:basicGroups;
      state={...next,plan,reviewed,recoverable};
      selected.clear();
      page=0;query='';
      tab=plan.rows.length || !recoverable.length ? 'all':'held';
    }
    function start(next) {
      lastResult=null;
      return withJob(t('폴더 검사 중','Scanning folder'),(signal,update)=>analyze(next,signal,update));
    }
    function measure() {
      const {name,demo,entries,held,skipped,limited,handle,editable}=state;
      return start({name,demo,entries,held,skipped,limited,handle,editable});
    }
    function review(prefix) {
      const snapshot=reviewSnapshot(state.plan.rows,prefix);
      // The demo can keep its entire virtual tree, including other folders.
      return start({...state,review:snapshot,held:[...state.held],entries:[...state.entries]});
    }
    async function choose() {
      if (!canPick) return folderInput.click();
      try {
        const handle=await window.showDirectoryPicker({mode:'read'});
        if (ctx.active) await start({handle,name:handle.name,editable:typeof handle.requestPermission==='function'});
      } catch(e) {
        if (e.name!=='AbortError' && ctx.active) toast(t('폴더 접근이 제한됩니다. 읽기 전용으로 열어 주세요.',
          'Folder access is restricted. Open a read-only copy.'),'warn');
      }
    }
    function localFiles(files) {
      const rootName=files[0]?.webkitRelativePath?.split('/')[0];
      const entries=[];
      let skipped=0;
      const input=files.slice(0,20000);
      const workingCopies=new Set();
      for (const file of files) {
        const match=file.webkitRelativePath?.match(/^(.*\/)(?:\.git|\.hg|\.svn)(?:\/|$)/i);
        if (match) workingCopies.add(match[1]);
      }
      for (const file of input) {
        const full=file.webkitRelativePath || file.name;
        const parts=full.split('/');
        if (!safePath(full) || (workingCopies.size && parts.some((_,i)=>
          workingCopies.has(parts.slice(0,i+1).join('/')+'/')))) { skipped++; continue; }
        const path=file.webkitRelativePath ? full.split('/').slice(1).join('/') : full;
        if (path && safePath(path)) entries.push({path,file}); else skipped++;
      }
      if (!entries.length) { toast(t('검사할 수 있는 일반 파일을 선택하세요.','Choose files outside protected locations.'),'warn');return; }
      return start({name:rootName || t('선택한 파일','Selected files'),entries,held:[],skipped,limited:files.length>20000});
    }
    for (const input of [fileInput,folderInput]) input.addEventListener('change',()=>{
      const files=Array.from(input.files);
      input.value='';
      if (files.length) localFiles(files);
    });
    function demo() {
      if (scope==='disk') return start({name:t('자료 · 예시','Files · Example'),demo:true,editable:true,entries:diskExamples(),held:[],skipped:0});
      if (apps()) return start({name:t('시스템·앱 캐시 · 예시','System & apps · Example'),demo:true,editable:true,
        entries:appExamples(),held:[],skipped:0});
      return start({demo:true,editable:true,name:t('수업 자료 · 예시','Class materials · Example'),
        entries:examples(),held:[],skipped:0});
    }
    async function configure() {
      const result = await (currentDialog=apps()?appOptions(profile):settings(options));
      if (!result || !ctx.active) return;
      const previous=options, previousProfile=profile, before=state;
      if (apps()) profile=result;
      else options=result;
      if (state) {
        await start({...state});
        if (state===before && ctx.active) { options=previous; profile=previousProfile; render(); }
      } else initial();
    }

    const held = ()=>state.recoverable.map(entry=>({entry,path:entry.path,file:entry.file,code:'held',kind:'held'}));
    const chosen = ()=>[...selected];
    const reason = row=>row.rule ? groups[row.kind][0]+' · '+cacheReason[row.code]+
      ' · '+row.age+t('일 이상','+ days') : reasons[row.code]+(row.keep ? ' · '+row.keep : '');
    const candidateRows = ()=>tab==='held' ? held() : state.plan.rows.filter(row=>tab==='all' || row.kind===tab);
    const sorted = ()=>{
      const rows = candidateRows().filter(r=>includes(pathOf(r),query) || includes(reason(r),query));
      if (order==='date') rows.sort((a,b)=>a.file.lastModified-b.file.lastModified);
      else if (order==='name') rows.sort((a,b)=>a.path.localeCompare(b.path));
      else rows.sort((a,b)=>b.file.size-a.file.size);
      return rows;
    };
    function report(rows) {
      const csv = cleanerReport(
        [t('경로','Path'),t('분류','Category'),t('크기(바이트)','Bytes'),t('수정일','Modified'),t('판정 이유','Reason'),t('선택','Selected')],
        rows.map(row=>[pathOf(row),groups[row.kind][0],row.file.size,new Date(row.file.lastModified).toISOString(),
          reason(row),selected.has(row.entry)?'Y':'N']));
      download(new Blob([csv],{type:'text/csv;charset=utf-8'}),'Fileply-'+t('정리보고서','cleanup')+'.csv');
    }
    async function zip(keep) {
      const entries = keep ? state.entries.filter(e=>!selected.has(e) && !state.plan.excluded.has(e)) :
        chosen().map(e=>e.batch ? {path:e.batch+'/'+e.path,file:e.file} : e);
      if (!entries.length || entries.length>10000) return toast(t('ZIP에는 1~10,000개 파일이 필요합니다.',
        'A ZIP requires between 1 and 10,000 files.'),'warn');
      if (keep) {
        const ok = await (currentDialog=modal({title:labels.zip,body:h('div',{class:'cl-confirm'},
          h('strong',null,summary(entries)),h('p',null,t('검사한 파일 중 선택하지 않은 파일만 폴더 구조를 유지해 저장합니다. 보호·제외·미검사 항목은 포함되지 않습니다. 원본은 그대로 둡니다.',
            'Includes unselected scanned files, preserving folders. Excludes protected or skipped files. Originals are unchanged.'))),
          actions:[{label:t('취소','Cancel')},{label:labels.zip,primary:true,value:true}]}));
        if (!ctx.active || !ok) return;
      }
      await withJob(t('ZIP 만드는 중','Preparing ZIP'),async(signal,update)=>{
        const blob=await zipFolderEntries(entries,{signal,progress:v=>update(Math.round(v*100),100)});
        signal.throwIfAborted();
        download(blob,keep?'Fileply-clean.zip':'Fileply-selected.zip');
      });
    }
    async function transfer(mode) {
      const entries=chosen(), before=state;
      if (!entries.length || job || !before.editable || (mode==='purge' && entries.some(e=>!e.canPurge))) return;
      const known=cacheMatcher(before.name,defaultProfile()), configured=cacheMatcher(before.name,profile);
      const warn=apps() || entries.some(e=>known(e.path) || configured(e.path));
      if (!await (currentDialog=confirmAction(mode,entries,before.name,before.demo,warn)) || !ctx.active || state!==before) return;
      await withJob(labels[mode],async(signal,update)=>{
        let result;
        if (before.demo) {
          const src=mode==='hold' ? before.entries : before.held;
          for (const e of entries) {
            src.splice(src.indexOf(e),1);
            if (mode==='hold') before.held.push({...e,batch:t('예시','Example'),canPurge:!e.path.endsWith('.crdownload')});
            if (mode==='restore') before.entries.push({path:e.path,file:e.file});
          }
          result={moved:entries,failed:[]};
        } else {
          const permission=await before.handle.requestPermission({mode:'readwrite'});
          signal.throwIfAborted();
          if (permission!=='granted') {
            before.editable=false;
            throw new UserError(t('폴더 쓰기 권한이 없어 파일을 바꾸지 않았습니다.',
              'No write permission. Your files were not changed.'));
          }
          const keepers=new Map(before.plan.rows.filter(row=>row.keeper).map(row=>[row.entry,row.keeper]));
          result=await transfers[mode](before.handle,entries,{signal,onProgress:update,keepers});
        }
        history.unshift({mode,time:new Date(),demo:!!before.demo,cancelled:result.cancelled,
          processed:result.moved.length,skipped:entries.length-result.moved.length,bytes:sumBytes(result.moved)});
        if (history.length>50) history.pop();
        const moved=new Set(result.moved);
        before.entries=before.entries.filter(e=>!moved.has(e));
        before.held=before.held.filter(e=>!moved.has(e));
        before.plan.rows=before.plan.rows.filter(row=>!moved.has(row.entry));
        selected.clear();
        lastResult={mode,...result};
        if (!ctx.active) return;
        // Do not leave obsolete handles selectable after an interrupted mutation.
        before.stale=true;
        update(0,null,t('변경 사항 확인 중','Checking results'));
        await analyze({...before,stale:false},signal,update);
        if (mode==='hold' && result.moved.length) tab='held';
      });
    }

    function resultNote() {
      if (!lastResult) return null;
      const {mode,moved,failed,cancelled}=lastResult;
      const headline = (state.demo?t('예시 · ','Example · '):'') +
        labels[mode]+' · '+summary(moved)+(cancelled?t(' · 중지됨',' · stopped'):'');
      const detail = mode==='hold' ? t('보관함으로 이동한 파일은 아직 공간을 차지합니다.',
        'Files in the holding folder still take up space.') : mode==='purge' ?
        t('삭제한 파일 크기의 합계입니다. 실제 여유 공간은 다를 수 있습니다.',
          'The total is the size of removed files. Actual space recovered may differ.') : '';
      return h('div',{class:'cl-result',role:'status'},icon('check'),h('div',null,h('strong',null,headline),
        detail ? h('p',null,detail):null,
        mode!=='purge' && (cancelled || failed.length) ? h('p',null,t(
          '사본이 두 위치에 남을 수 있습니다. 다시 검사하고 원래 경로와 보관함을 모두 확인하세요.',
          'Copies can remain in both locations. Rescan and check the original path and holding folder.')):null,
        failed.length ? h('details',null,h('summary',null,
          t('처리하지 못한 항목 ','Skipped ')+count(failed.length)),failed.map(({entry,reason})=>
            h('p',null,text(entry.path),' · ',problems[reason] || problems.error))):null));
    }
    function render() {
      if (scope==='disk' && !state.review) return fill(root,usageView(state,initial,measure,review));
      const reviewing=state.review;
      const {handle,demo,editable,reviewed:entries,plan,name,skipped,limited}=state;
      const rows = plan.rows;
      if (state.stale) {
        fill(root,resultNote(),h('p',null,t('처리 결과를 다시 검사해 주세요.','Refresh the scan to review the results.')),
          button(t('다시 검사','Rescan'),()=>start({...state,stale:false}),'btn-primary'),button(t('닫기','Close'),initial));
        return;
      }
      const grouped = new Map(apps()?[]:kinds.map(key=>[key,[]]));
      for (const row of rows) {
        if (!grouped.has(row.kind)) grouped.set(row.kind,[]);
        grouped.get(row.kind).push(row);
      }
      if (apps()) {
        const sorted=[...grouped].sort((a,b)=>sumBytes(b[1])-sumBytes(a[1]));
        grouped.clear();
        for (const [key,list] of sorted) grouped.set(key,list);
      }
      const heldMode=tab==='held';
      const total = sumBytes(rows);
      const counts = new Map([['all',rows],...grouped,['held',held()]]);
      const tabs = h('nav',{class:'cl-groups','aria-label':t('분류','Categories')});
      const bar = h('div',{class:'cl-meter','aria-hidden':'true'});
      if (heldMode && state.recoverable.length) bar.append(h('i',{style:{background:groups.held[2],width:'100%'}}));
      if (!heldMode && total) for (const [key,list] of grouped) {
        const part=sumBytes(list);
        if (part) bar.append(h('i',{style:{background:groups[key][2],width:(100*part/total)+'%'}}));
      }
      for (const [key,list] of counts) {
        const [label,symbol,color]=groups[key];
        if (!list.length && key!=='all' && key!=='held') continue;
        if (key==='held' && !editable && !list.length) continue;
        tabs.append(h('button',{type:'button',dataset:{kind:key},class:'cl-group',
          'aria-pressed':String(key===tab),style:'--cl-cat:'+color,
          onclick:()=>{
            if ((tab==='held')!==(key==='held') || (apps() && key!==tab)) selected.clear();
            tab=key;page=0;query='';render();
          }},icon(symbol),h('span',null,label,h('small',null,count(list.length))),h('strong',null,fmtBytes(sumBytes(list)))));
      }
      const pill = demo ? t('예시 모드','Demo') : editable ? (apps()?t('시스템·앱 캐시','System & apps'):t('폴더 검사','Folder scan')) : t('읽기 전용','Read-only');
      const reportButton=button('CSV',()=>report(sorted()),'cl-report','download');
      reportButton.title=t('현재 목록 보고서 저장','Export current list');
      const head=h('div',{class:'cl-heading'},h('div',{class:'cl-place'},icon('files'),text(reviewing?.prefix?name+' / '+reviewing.prefix.slice(0,-1):name),
        h('span',{class:'cl-pill'},pill)),h('div',{class:'cl-actions'},records(),reviewing ?
          button(t('사용량으로 돌아가기','Back to usage'),measure,'cl-back-usage','arrowL') : more(),
        handle && !reviewing ? button(t('다시 검사','Rescan'),()=>start({...state,editable:typeof handle.requestPermission==='function'}),'cl-refresh','rotate'):null,
        button(t('다른 폴더','Change folder'),initial,'cl-reset','swap')));
      const overview=h('div',{class:'cl-overview'},
        h('div',null,h('small',null,heldMode ? t('보관 중','Held')+' · '+count(state.recoverable.length) : t('정리 후보','Candidates')+' · '+count(rows.length)),h('strong',null,fmtBytes(heldMode?sumBytes(state.recoverable):total))),
        h('div',{class:'cl-bar-block'},bar,h('div',null,h('span',null,(reviewing?t('다시 확인한 후보 ','Rechecked '):t('검사한 파일 ','Scanned '))+summary(entries)),
          h('span',null,heldMode ? t('보관함 이동 후에도 용량은 유지됩니다.','Held files still occupy space.') : reviewing ? t('이동 전 경로와 판정 이유를 확인하세요.','Review paths and reasons before moving.') : t('최근 수정으로 보존 ','Recent files kept · ')+count(plan.recent)))));
      const warnings=[];
      if (reviewing && !lastResult && reviewing.count>rows.length) warnings.push(
        t('변경되었거나 확인할 수 없어 제외한 후보 ','Changed or unavailable candidates · ')+(reviewing.count-rows.length));
      if (skipped && !reviewing) warnings.push(t('제외한 파일·폴더 ','Skipped items · ')+count(skipped));
      if (plan.protectedCount) warnings.push(t('보호한 파일 ','Protected files · ')+count(plan.protectedCount));
      if (plan.unchecked) warnings.push(t('중복 미확인 ','Uncompared files · ')+count(plan.unchecked));
      if (limited) warnings.push(t('검사 한도에 도달했습니다. 더 작은 폴더를 선택하세요.','Scan limit reached. Choose a smaller folder.'));
      const note=heldMode ?
        t('같은 폴더를 다시 열어 복원할 수 있습니다. 영구 삭제는 이 창에서 옮기고 검증한 파일에만 가능합니다.',
          'Reopen the same folder to restore files. Only files moved and verified in this session can be deleted permanently.') :
        apps() ? t('대상 앱을 종료하고 경로를 확인하세요. 미완료 다운로드를 옮기면 이어받기가 중단될 수 있습니다.',
          'Quit the apps and review paths. Moving partial downloads may prevent resuming them.') :
        t('마지막 수정 후 '+options.days+'일 이상 지난 파일입니다. 이동 전에 경로와 이유를 확인하세요.',
          'Modified at least '+options.days+' days ago. Review each path and reason before moving.');
      const info = h('div',{class:'cl-note'},icon('info'),h('span',null,demo ? t('예시 전용입니다. 실제 파일은 바뀌지 않습니다. ',
        'Demo only. No changes to real files. '):'',note, warnings.length?' '+warnings.join(' · '):''));
      const list=h('div',{class:'cl-list'}), foot=h('div',{class:'cl-foot'}), pages=h('div',{class:'cl-paging'});
      const search=h('input',{class:'inp cl-search',type:'search',value:query,
        placeholder:t('파일명·경로 검색','Filter by name or path'),'aria-label':t('결과 검색','Search results'),
        oninput:()=>{query=search.value;page=0;paint();}});
      const sort=h('select',{class:'inp cl-sort','aria-label':t('정렬 기준','Sort by'),onchange:()=>{order=sort.value;page=0;paint();}},
        [['size',t('큰 파일순','Largest')],['date',t('오래된순','Oldest')],['name',t('이름순','Name')]].map(([value,label])=>h('option',{value,selected:value===order},label)));
      const mark=button(reviewing?t('캐시 최대 50개 선택','Select up to 50 caches'):apps()?t('캐시만 선택','Select caches'):t('캐시·임시 선택','Select caches & temp'),()=>{
        if (apps()) selected.clear();
        for (const r of sorted()) {
          if (quick(r)) selected.add(r.entry);
          if (reviewing && selected.size===50) break;
        }
        paint();
      },'cl-quick','check');
      const title=h('div',{class:'cl-listbar'},search,sort,heldMode || (reviewing && (tab==='all' || !grouped.get(tab)?.some(quick))) ? null:mark,reportButton);
      const clear=button(t('선택 해제','Clear'),()=>{selected.clear();paint();},'cl-clear');
      function refreshFooter() {
        const entries=chosen();
        const active=entries.length>0;
        const offscreen=entries.filter(e=>!index.has(e)).length;
        const summaryLabel=active ? summary(entries) : t('선택한 파일 없음','Nothing selected');
        const act=(mode,disabled=false,cls='')=>{
          const b=button(labels[mode],()=>mode==='zip'||mode==='backup' ? zip(mode==='zip') : transfer(mode),
            'cl-'+mode+' '+cls,mode==='zip'||mode==='backup'?'download':mode==='hold'?'tray':mode==='restore'?'undo':'trash');
          b.disabled=disabled || !active;
          return b;
        };
        const canDelete=entries.every(e=>e.canPurge);
        clear.disabled=!active;
        fill(foot,h('div',{class:'cl-picked','aria-live':'polite'},h('strong',null,summaryLabel),
          offscreen?h('small',null,t('다른 목록의 파일 포함 ','Also selected off-screen · ')+count(offscreen)):null),
          h('div',{class:'cl-actions'},clear,
            !demo && active ? act('backup'):null,
            heldMode ? [act('restore',!editable,'btn-primary'),act('purge',!editable || !canDelete,'btn-danger')]:
              editable ? act('hold',false,'btn-primary') : apps() ? null : act('zip',false,'btn-primary')));
      }
      let index;
      function paint() {
        const all=sorted();
        const last=Math.max(0,Math.ceil(all.length/pageSize)-1);
        page=Math.min(page,last);
        const visible=all.slice(page*pageSize,(page+1)*pageSize);
        index=new Map(visible.map(({entry},i)=>[entry,i]));
        mark.disabled=!all.some(quick);
        reportButton.disabled=!all.length;
        const checks=visible.map((row,i)=>{
          const {entry,file,kind}=row;
          const box=h('input',{type:'checkbox',checked:selected.has(entry),'aria-label':pathOf(row),
            onchange:()=>{box.checked ? selected.add(entry) : selected.delete(entry);refreshFooter();}});
          const [title,symbol,color]=groups[kind];
          const directory=row.path.slice(0,Math.max(0,row.path.lastIndexOf('/'))) || name;
          const line=heldMode ? t('보관 일시 ','Held ')+entry.batch.slice(0,15).replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/,'$1.$2.$3 $4:$5:$6 UTC')+
            (entry.canPurge?'':t(' · 복원만 가능',' · Restore only')) : reason(row);
          return h('label',{class:'cl-row',dataset:{index:i}},box,
            h('div',{class:'cl-file'},h('strong',null,text(file.name)),h('span',null,text(directory)),h('small',null,text(line))),
            h('span',{class:'cl-type',style:'--cl-cat:'+color},icon(symbol),title),
            h('div',{class:'cl-bytes'},h('strong',null,fmtBytes(file.size)),h('span',null,fileDate(file))));
        });
        fill(list,visible.length?checks:h('div',{class:'cl-empty'},icon('shield'),
          query ? t('검색 결과가 없습니다.','No matches.') : heldMode ? t('보관함이 비어 있습니다.','The holding folder is empty.') :
            reviewing ? t('현재 위치에 정리 후보가 없습니다. 사용량으로 돌아가 다시 분석할 수 있습니다.',
              'No candidates here. Return to usage for a fresh scan.') :
            apps()? t('선택한 규칙에 맞는 캐시가 없습니다. 앱 폴더 또는 캐시 상위 폴더를 선택하세요.',
            'No matching caches. Select an app folder or cache parent directory.') :
          t('이 기준에 맞는 정리 후보가 없습니다.','No candidates match these rules.')));
        list.scrollTop=0;
        const prev=button(t('이전','Previous'),()=>{page--;paint();},'','arrowL');
        const next=button(t('다음','Next'),()=>{page++;paint();},'','arrowR');
        prev.disabled=page===0;next.disabled=page===last;
        fill(pages,last?[prev,h('span',null,(page+1)+' / '+(last+1)),next]:null);
        refreshFooter();
      }
      paint();
      fill(root,head,resultNote(),overview,info,h('div',{class:'cl-work'+(apps()?' cl-app-review':'')},tabs,
        h('section',{class:'cl-review'},title,list,pages)),foot);
    }
    initial();
    if (ctx.initialFiles?.length) localFiles(Array.from(ctx.initialFiles));
  },
};
