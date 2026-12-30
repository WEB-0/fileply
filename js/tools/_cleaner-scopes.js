import { h, fill, icon, modal, toast } from '../core/dom.js';
import { fmtBytes, download } from '../core/files.js';
import { cleanerReport, sumBytes } from '../core/cleaner-plan.js';
import { defaultProfile, folderUsage, parseProfile, pathsFor, ruleList } from '../core/cleaner-catalog.js';
import { t, button, text, count, examples, labels } from './_cleaner-view.js';

const prefKey='fileply:cleanup:catalog:1';
const activeNative=window.fileplyDesktop===true && window.fileplyCleanupWindow===true &&
  ['fileply://workspace/index.html','https://fileply.invalid/index.html'].includes(location.protocol+'//'+location.host+location.pathname);
const launch=()=>activeNative ? h('a',{class:'btn btn-primary cl-native',href:'/native/cleanup'},
  icon('eraseDisk'),t('컴퓨터 정리 창 열기','Open desktop cleanup')):null;
const families={
  system:[t('시스템','System'),'eraseDisk','#506cb2'],
  browser:[t('브라우저','Browsers'),'globe','#5f67ba'],
  work:[t('업무·메신저','Work & chat'),'grid','#9066b0'],
  dev:[t('개발 도구','Development'),'layers','#ba7426'],
  custom:[t('직접 추가','Custom'),'plus','#4183b8'],
};
const title=rule=>t(rule.name,rule.en);
export const appGroups=profile=>Object.fromEntries(ruleList(profile).map(rule=>[
  rule.id,[title(rule),...families[rule.family].slice(1)]]));
export const cacheReason={
  http:t('웹 콘텐츠 캐시','Web content cache'),script:t('코드·그래픽 캐시','Code or graphics cache'),
  firefox:t('페이지 캐시','Page cache'),shader:t('그래픽 셰이더 캐시','Shader cache'),
  diagnostic:t('진단 보고서 · 오류 분석에 필요할 수 있음','Diagnostic report · may be useful for debugging'),
  partial:t('이어받기 중단 가능 · 보관 및 복원만 가능','May prevent resuming · hold and restore only'),
  hang:t('응답 지연·리소스 기록 · 문제 해결에 필요할 수 있음','Hang or resource report · may be useful for debugging'),
  errorTemp:t('오류 보고 임시 자료 · 문제 해결에 필요할 수 있음','Error report data · may be useful for debugging'),
  compute:t('GPU 연산 캐시','GPU compute cache'),
  dump:t('오류 덤프 · 문제 해결에 필요할 수 있음','Crash dump · may be useful for debugging'),
  temporary:t('오래된 사용자 임시 파일','Old user temp file'),apple:t('응답 데이터 캐시','Cached responses'),
};
export function loadProfile() {
  try { return parseProfile(localStorage.getItem(prefKey)); } catch { return defaultProfile(); }
}
export function scopeTabs(scope,choose) {
  return h('div',{class:'cl-scopes'},h('nav',{'aria-label':t('검사 범위','Scan scope')},
    [['folder','files',t('내 폴더','My folder')],['apps','grid',t('시스템·앱 캐시','System & apps')],
      ['disk','eraseDisk',t('컴퓨터 전체','Computer')]].map(([key,symbol,label])=>
      h('button',{type:'button','aria-pressed':String(scope===key),dataset:{scope:key},
        onclick:()=>choose(key)},icon(symbol),label))),scope!=='disk'?launch():null);
}
export function appStart(profile,pick,demo,options,readonly) {
  const rules=ruleList(profile);
  const selected=rules.filter(r=>profile.ids.includes(r.id));
  return [
    h('div',{class:'cl-front cl-front-apps'},
      h('div',{class:'cl-front-copy'},
        h('div',{class:'cl-kicker'},icon('shield'),t('경로와 파일명 대조','Path and filename checks')),
        h('h2',null,t('앱마다 쌓인 캐시를 확인하세요','Review caches by app')),
        h('p',null,t('앱을 종료한 뒤 Caches, Local 또는 개별 앱 폴더를 선택하세요. 웹에서는 선택한 위치만 검사합니다.',
          'Quit the app first. Choose Caches, Local or an individual app folder. The web tool only scans the folder you pick.')),
        h('div',{class:'cl-front-actions'},pick,options,demo)),
      h('div',{class:'cl-sample-guide'},h('strong',null,t('검사 기준','Scan rules')),
        h('b',null,selected.length,h('small',null,' / '+rules.length)),
        h('span',null,t('규칙 사용 · 최소 '+profile.days+'일 경과','rules enabled · at least '+profile.days+' days old')))),
    h('div',{class:'cl-intro-head'},h('h3',null,t('검사할 시스템 항목과 앱','Included system data and apps')),readonly),
    h('div',{class:'cl-family-list'},Object.entries(families).map(([key,[name,symbol,color]])=>{
      const active=selected.filter(r=>r.family===key);
      if (!active.length) return null;
      return h('div',null,h('strong',{style:{color}},icon(symbol),name),
        h('span',null,active.map(title).join(' · ')),h('b',null,active.length));
    })),
    h('div',{class:'cl-note'},icon('info'),h('span',null,
      t('로그인 정보와 문서는 검사 대상에서 제외합니다. 브라우저에서 허용하지 않는 위치는 데스크톱 앱의 저장 공간 정리 (베타) 메뉴를 이용하세요.',
        'Login data and documents are excluded. Use Storage cleanup (Beta) in the desktop app for locations blocked by the browser.'))),
  ];
}

export function diskStart(pick,demo) {
  const card=(symbol,label,detail)=>h('div',{class:'cl-intro-item'},icon(symbol),h('div',null,h('strong',null,label),h('p',null,detail)));
  return [
    h('div',{class:'cl-front'},
      h('div',{class:'cl-front-copy'},h('div',{class:'cl-kicker'},icon('shield'),t('사용량 분석과 선택 정리','Analyze and clean')),
        h('h2',null,t('용량을 확인하고 필요한 곳만 정리하세요','See what’s using space and choose what to clean')),
        h('p',null,activeNative ? t('정리 창에서 디스크를 분석하세요. 볼륨별로 사용량을 확인하고 캐시와 임시 파일을 골라 옮길 수 있습니다.',
          'Open desktop cleanup to analyze accessible folders across your computer, then choose apps to review.') :
          t('Mac·Windows 앱은 컴퓨터 전체를 분석하고 정리합니다. 웹에서는 선택한 폴더에서 정리 후보를 확인하고 쓰기 권한을 허용한 뒤 보관함으로 옮길 수 있습니다.',
            'Use Fileply for Mac or Windows for whole-computer cleanup. Here, review a folder and grant write access to move selected files into holding.')),
        h('div',{class:'cl-front-actions'},launch(),pick,demo)),
      h('div',{class:'cl-visual','aria-hidden':'true'},h('i'),h('i'),h('div',null,icon('eraseDisk')))),
    h('div',{class:'cl-intro-head'},h('h3',null,t('데스크톱 앱에서 시작하기','Start in the desktop app'))),
    h('div',{class:'cl-intro'},
      card('layers','macOS',t('파일 → 저장 공간 정리 (베타) → 이 Mac 전체','File → Storage cleanup (Beta) → This Mac')),
      card('grid','Windows',t('작업 표시줄의 Fileply 우클릭 → 저장 공간 정리 (베타) → PC 전체 분석','Right-click the tray icon → Storage cleanup (Beta) → Analyze PC')),
      card('shield',t('보호된 위치','Protected locations'),t('시스템 정리 화면에서 운영체제의 저장 공간 설정을 열어 확인하세요.',
        'Review protected system files in the storage settings provided by your OS.'))),
  ];
}

export function appOptions(initial) {
  let rules=ruleList(initial), enabled=new Set(initial.ids), custom=initial.custom.slice();
  const days=h('select',{class:'inp','aria-label':t('최소 경과일','Minimum age')},[7,14,30,60,90,180].map(n=>
    h('option',{value:n,selected:initial.days===n},n+t('일 이상','+ days'))));
  const find=h('input',{type:'search',class:'inp',placeholder:t('앱·경로 검색','Search apps and paths'),'aria-label':t('앱 검색','Find apps')});
  const keep=h('input',{type:'checkbox'});
  try {keep.checked=!!localStorage.getItem(prefKey);} catch {keep.disabled=true;}
  const list=h('div',{class:'cl-catalog-list'}), amount=h('strong',{'aria-live':'polite'});
  const current=()=>parseProfile(JSON.stringify({version:1,days:+days.value,custom,ids:[...enabled]}));
  const input=h('input',{type:'file',hidden:true,accept:'.json,application/json'});
  const name=h('input',{class:'inp',placeholder:t('앱 폴더명','App folder name'),maxLength:56,'aria-label':t('추가할 앱 폴더명','New app folder name')});
  const feedback=h('p',{role:'status',class:'cl-rule-feedback'});
  const reset=()=>setProfile(defaultProfile());
  function setProfile(profile) {
    feedback.textContent='';
    custom=profile.custom.slice();
    rules=ruleList(profile);
    enabled=new Set(profile.ids);
    days.value=profile.days;
    find.value='';
    draw();
  }
  const add=()=>{
    const id='custom-'+custom.length;
    try {
      setProfile(parseProfile(JSON.stringify({version:1,days:+days.value,custom:[...custom,name.value.trim()],ids:[...enabled,id]})));
      name.value='';
      list.scrollTop=list.scrollHeight;
    } catch { feedback.textContent=t('중복되지 않는 앱 폴더명만 입력하세요. 경로는 사용할 수 없고 최대 16개까지 추가할 수 있습니다.',
      'Enter a unique folder name without a path. Up to 16 custom apps are supported.'); }
  };
  input.onchange=async()=>{
    const file=input.files[0];
    input.value='';
    if (!file) return;
    try {
      if (file.size>32768) throw Error();
      const profile=parseProfile(await file.text());
      if (dialog.element.open) setProfile(profile);
    } catch {feedback.textContent=t('Fileply 규칙 파일을 확인하세요.','Check the Fileply rules file.');}
  };
  const save=()=>download(new Blob([JSON.stringify(current(),null,2)],{type:'application/json'}),'Fileply-cleaner.json');
  const exportButton=button(t('규칙 내보내기','Export rules'),save,'cl-export-rules','download');
  const body=h('div',{class:'cl-catalog'},
    h('div',{class:'cl-catalog-tools'},find,days,button(t('기본값','Reset'),reset,'cl-defaults')),
    h('div',{class:'cl-catalog-tools'},amount,h('span',null,t('오류 덤프와 진단 보고서는 30일 이상 경과한 파일만 표시합니다.',
      'Crash dumps and diagnostic reports must be at least 30 days old.'))),
    list,
    h('details',{class:'cl-add-app'},h('summary',null,t('앱 폴더 규칙 추가','Add app folder rule')),
      h('p',null,t('Electron 앱의 폴더 이름을 입력하세요. 지정된 웹·코드·GPU 캐시 경로와 생성 파일명만 인식합니다.',
        'Enter an Electron app folder name. Only generated files under preset web, code and GPU cache paths match.')),
      h('div',{class:'cl-catalog-tools'},name,button(t('추가','Add'),add,'cl-add-rule','plus'))),
    feedback,h('div',{class:'cl-catalog-tools'},input,button(t('규칙 가져오기','Import rules'),()=>input.click(),'cl-import-rules'),
      exportButton,h('label',null,keep,t('이 기기에 규칙 저장','Remember rules here'))));
  const dialog=modal({title:t('시스템·앱 검사 기준','System & app rules'),wide:true,body,actions:[
    {label:t('취소','Cancel')},{label:t('적용','Apply'),primary:true,value:()=>{
      const profile=current();
      try {
        if (keep.checked) localStorage.setItem(prefKey,JSON.stringify(profile));
        else localStorage.removeItem(prefKey);
      } catch { if (keep.checked) toast(t('규칙을 저장하지 못했습니다.','Could not save rules.'),'warn'); }
      return profile;
    }},
  ]});
  function update() {
    amount.textContent=enabled.size+' / '+rules.length+t('개 선택',' selected');
    exportButton.disabled=dialog.box.querySelector('.btn-primary').disabled=enabled.size===0;
  }
  function removeRule(id) {
    const kept=custom.map((name,i)=>({name,key:'custom-'+i})).filter(r=>r.key!==id);
    const ids=[...enabled].filter(key=>!key.startsWith('custom-'));
    kept.forEach((r,i)=>{ if (enabled.has(r.key)) ids.push('custom-'+i); });
    setProfile({custom:kept.map(r=>r.name),days:+days.value,ids});
  }
  function draw() {
    const term=find.value.trim().toLowerCase();
    const blocks=[];
    for (const [key,[label]] of Object.entries(families)) {
      const items=rules.filter(r=>r.family===key && (title(r)+' '+r.roots.join(' ')).toLowerCase().includes(term));
      if (!items.length) continue;
      const all=h('input',{type:'checkbox'});
      const boxes=items.map(r=>h('input',{type:'checkbox',value:r.id,checked:enabled.has(r.id)}));
      const refresh=()=>{
        all.checked=boxes.every(box=>box.checked);
        all.indeterminate=!all.checked && boxes.some(box=>box.checked);
        update();
      };
      all.onchange=()=>{
        const checked=all.checked;
        for (const box of boxes) { box.checked=checked; box.onchange(); }
      };
      const rows=items.map((rule,i)=>{
        const box=boxes[i];
        box.onchange=()=>{box.checked?enabled.add(rule.id):enabled.delete(rule.id);refresh();};
        const paths=pathsFor(rule);
        const description=paths.map(({folder,format})=>folder.replace('@profile','{Default, Profile N}').replace('@firefox','{profile}')+' · '+cacheReason[format]);
        return h('div',{class:'cl-rule'},h('label',null,box,title(rule)),
          h('details',null,h('summary',null,rule.roots[0]+' · '+paths.length+t('개 경로',' paths')),
            description.map(line=>h('div',null,line)),key==='custom'?
              button(t('규칙 제거','Remove rule'),()=>removeRule(rule.id),'cl-remove-rule'):null));
      });
      refresh();
      blocks.push(h('section',null,h('label',null,all,label),rows));
    }
    fill(list,blocks.length?blocks:h('p',null,t('일치하는 앱이 없습니다.','No matches.')));
    update();
  }
  find.oninput=draw;
  draw();
  return dialog;
}

// Keep aggregate history in memory only. Never retain a path or a handle here.
export function activityLog(history) {
  const title=t('작업 기록','Activity');
  const headings=[t('시각','Time'),t('작업','Action'),t('처리','Processed'),t('미처리','Skipped'),t('크기(바이트)','Bytes')];
  const label=row=>(row.demo?t('예시 · ','Demo · '):'')+labels[row.mode]+(row.cancelled?t(' · 중지',' · stopped'):'');
  const save=()=>download(new Blob([cleanerReport(headings,history.map(row=>[
    row.time.toISOString(),label(row),row.processed,row.skipped,row.bytes]))],{type:'text/csv;charset=utf-8'}),'Fileply-activity.csv');
  const body=h('div',{class:'cl-activity'},
    h('p',null,t('이 도구를 연 동안의 최근 작업을 50건까지 표시합니다. 파일명과 경로는 기록하지 않습니다.',
      'Up to 50 recent actions since opening this tool. Names and paths are omitted.')),
    history.map(row=>h('div',null,h('strong',null,label(row)),h('span',null,row.time.toLocaleString()),
      h('span',null,t('처리 ','Processed ')+count(row.processed)+' · '+fmtBytes(row.bytes)+' · '+t('미처리 ','Skipped ')+count(row.skipped)))),
    button(t('기록 CSV 저장','Save activity CSV'),save,'cl-activity-save','download'));
  return modal({title,body,actions:[{label:t('닫기','Close'),primary:true}]});
}

export function appExamples() {
  return [
    ['Chrome/Default/Cache/Cache_Data/f_9900ff',3500,53],
    ['Chrome/Profile 2/Code Cache/js/aa33445566778899_0',1050,76],
    ['Firefox/Profiles/abc.default/cache2/entries/'+'d'.repeat(40),2100,64],
    ['Slack/Cache/Cache_Data/66aabbcc44336677_1',725,92],
    ['Discord/Code Cache/wasm/cc88990011334455_0',1620,85],
    ['Code/Cache/Cache_Data/f_cded11',2710,118],
    ['D3DSCache/13579abc.bin',1240,49],
    ['DiagnosticReports/App-2026-02-18.ips',400,77],
    ['CrashDumps/Viewer.dmp',870,65],
    ['Temp/preview.tmp',215,43],
    ['Temp/open.tmp',40,2],
  ].map(([path,kb,age])=>({path,file:new File([new Uint8Array(kb*1000)],path.split('/').at(-1),
    {lastModified:Date.now()-age*86400000})}));
}

export function diskExamples() {
  return [...appExamples(),...examples().map(e=>({...e,path:e.path.startsWith('다운로드/')?e.path:'Documents/'+e.path}))];
}

export function usageView(state,back,rescan,review) {
  const view=h('div',{class:'cl-usage'});
  let prefix='',page=0;
  const size=40;
  function show(path,n=0) {
    prefix=path;page=n;
    const {rows,total,count:items}=folderUsage(state.entries,prefix);
    const candidates=state.plan.rows.filter(row=>row.path.startsWith(prefix));
    const ranked=new Map();
    for (const {path,file} of candidates) {
      const end=path.indexOf('/',prefix.length);
      const key=end<0?path:path.slice(0,end+1);
      const group=ranked.get(key) || {count:0,bytes:0};
      group.count++;
      group.bytes+=file.size;
      ranked.set(key,group);
    }
    const panel=h('div',{class:'cl-usage-review'},
      h('div',null,h('strong',null,t('이 위치의 정리 후보','Candidates here')+' · '+count(candidates.length)+' · '+fmtBytes(sumBytes(candidates))),
        h('p',null,candidates.length ?
          t('시스템·앱 규칙에 맞는 파일을 다시 확인합니다. 이동할 항목은 직접 선택하세요.',
            'Review matching files again and choose each item to move.') :
          t('규칙에 맞는 파일이 없습니다. 이전에 보관한 파일은 복원할 수 있습니다.',
            'No matches. Review any files held here earlier for recovery.'))),
      candidates.length || state.editable ? button(candidates.length?t('정리 후보 검토','Review cleanup'):t('보관함 확인','Check holding'),
        ()=>review(prefix),'btn-primary cl-review-disk','arrowR'):null);
    const parts=prefix.split('/').slice(0,-1);
    const exportList=()=>download(new Blob([cleanerReport([t('경로','Path'),t('파일 수','Files'),t('용량(바이트)','Bytes')],
      rows.map(row=>[row.path,row.count,row.size]))],{type:'text/csv;charset=utf-8'}),'Fileply-usage.csv');
    const slice=rows.slice(page*size,(page+1)*size);
    const pages=Math.ceil(rows.length/size);
    fill(view,
      h('div',{class:'cl-heading'},h('div',{class:'cl-place'},icon('eraseDisk'),
        t('폴더별 사용량','Folder usage'),h('span',{class:'cl-pill'},state.demo?t('예시 모드','Demo'):t('읽기 전용','Read-only'))),
        h('div',{class:'cl-actions'},button('CSV',exportList,'cl-report','download'),
          state.handle?button(t('다시 검사','Rescan'),rescan,'cl-refresh','rotate'):null,
          button(t('처음으로','Start over'),back,'cl-reset','arrowL'))),
      h('div',{class:'cl-note'},icon('info'),h('span',null,t('선택한 폴더에서 확인한 파일만 합산합니다. ',
        'Totals include only measured files in the selected folder. '),
        state.skipped?t('건너뛴 항목 ','Skipped entries · ')+state.skipped+' ':'',
        state.limited?t('검사 한도에 도달했습니다.','Scan limit reached.'):'',state.held.length?t('보관함 제외','Holding folder excluded'):'')),
      h('div',{class:'cl-crumbs'},button(state.name,()=>show(''),'cl-root-dir'),
        parts.map((part,i)=>[icon('arrowR'),button(part,()=>show(parts.slice(0,i+1).join('/')+'/'),'cl-ancestor')]),
        h('strong',null,count(items)+' · '+fmtBytes(total))),
      panel,
      h('div',{class:'cl-tree'},slice.length?slice.map(row=>{
        const ratio=total?row.size/total:0, offer=ranked.get(row.path);
        const detail=offer ? t('정리 후보 ','For review · ')+count(offer.count)+' · '+fmtBytes(offer.bytes) : '';
        return h(row.folder?'button':'div',{class:'cl-disk-row',...(row.folder?{type:'button',onclick:()=>show(row.path)}:{})},
          icon(row.folder?'layers':'files'),h('div',null,text(row.name),
            row.folder || offer ? h('small',null,row.folder?count(row.count):'',
              offer?h('b',{class:'cl-offer'},row.folder?'  /  ':'',detail):null):null),
          h('div',{class:'cl-meter'},h('i',{style:{background:row.folder?'#44699c':'#7392bd',width:(ratio*100)+'%'}})),
          h('span',null,(100*ratio).toFixed(1)+'%'),h('strong',null,fmtBytes(row.size)),row.folder?icon('arrowR'):null);
      }):h('span',{class:'cl-empty'},t('검사할 파일이 없습니다.','No files to measure.'))),
      h('div',{class:'cl-paging'},pages>1?[page?button(t('이전','Previous'),()=>show(prefix,page-1)):null,
        (page+1)+' / '+pages,page+1<pages?button(t('다음','Next'),()=>show(prefix,page+1)):null]:null));
  }
  show('');
  return view;
}
