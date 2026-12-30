import { h, icon, modal } from '../core/dom.js';
import { fmtBytes } from '../core/files.js';
import { english, localize } from '../lang.js';
import { kinds, sumBytes } from '../core/cleaner-plan.js';
import { HOLDING } from '../core/cleaner-storage.js';

export const t = (ko,en)=>english ? localize(en) : ko;
export const button = (label,fn,cls='',symbol)=>h('button',{type:'button',class:'btn btn-sm '+cls,onclick:fn},
  symbol ? icon(symbol) : null,label);
export const text = value=>h('bdi',{dir:'auto'},value);
export const count = n=>n.toLocaleString()+t('개',n===1?' file':' files');
export const groups = {
  all:[t('정리 후보','Candidates'),'list','#34577c'],
  cache:[t('캐시·미리보기','Caches & previews'),'image','#5563be'],
  temp:[t('임시 파일','Temporary files'),'files','#307ad4'],
  partial:[t('미완료 다운로드','Partial downloads'),'download','#b96e24'],
  log:[t('로그·오류 기록','Logs & crashes'),'list','#7a66ca'],
  installer:[t('설치 파일','Installers'),'tray','#bf6584'],
  duplicate:[t('중복 사본','Duplicates'),'copy','#458eb4'],
  large:[t('대용량 파일','Large files'),'expand','#526779'],
  held:[t('보관함','Holding folder'),'tray','#5b6b81'],
};
export const reasons = {
  metadata:t('폴더 보기 설정이나 미리보기 정보','Folder view or thumbnail data'),
  render:t('그래픽·브라우저의 생성 캐시 이름과 위치 일치','Generated cache name and folder match'),
  temporary:t('임시 파일 확장자 .tmp 또는 .temp','Temporary file extension .tmp or .temp'),
  cache:t('캐시 확장자 .cache','Cache file extension .cache'),
  download:t('미완료 다운로드 형식 · 재개할 파일인지 확인','Partial download · check if still needed'),
  log:t('로그 파일 · 문제 진단에 필요할 수 있음','Log file · may be needed for troubleshooting'),
  dump:t('오류 분석용 덤프 · 진단 필요 여부 확인','Crash dump · may be needed for diagnosis'),
  package:t('설치용 파일 · 재설치에 필요할 수 있음','Installer · check if needed for reinstalling'),
  large:t('용량 기준 초과 · 내용을 직접 확인하세요','Size threshold reached · check the contents'),
  copy:t('내용이 일치합니다. 남겨 둘 파일','Identical contents. Retained file'),
  held:t('보관함에 이동한 파일','Previously set aside'),
};
export const labels = {
  hold:t('보관함으로 이동','Move to holding folder'),
  restore:t('원래 위치로 복원','Restore to original location'),
  purge:t('영구 삭제','Delete permanently'),
  zip:t('남길 파일 ZIP 저장','ZIP kept files'),
  backup:t('선택 파일 ZIP 저장','ZIP selected files'),
};
export const problems = {
  keeper:t('남길 파일이 바뀌었거나 확인되지 않음','Retained file missing or changed'),
  changed:t('검사 후 변경됨','Changed since the scan'), exists:t('같은 이름의 파일이 있음','Destination exists'),
  permission:t('권한 부족','Permission denied'), invalid:t('안전 확인 실패','Safety check failed'),
  verify:t('사본 검증 실패','Copy verification failed'),error:t('처리하지 못함','Could not process'),
};

export function settings(options) {
  const select = (name,items,value)=>h('select',{class:'inp','aria-label':name},
    items.map(([id,label])=>h('option',{value:String(id),selected:id===value},label)));
  const age = t('마지막 수정 후','Last modified');
  const size = t('대용량 기준','Large files');
  const days = select(age,[7,14,30,60,90,180].map(n=>[n,n+t('일 이상','+ days ago')]),options.days);
  const large = select(size,[10,50,100,500,1000].map(n=>[n,n+' MB '+t('이상','or more')]),options.largeMB);
  const toggles=kinds.map(key=>[key,h('input',{type:'checkbox',value:key,checked:options.enabled.includes(key)})]);
  const enabled=()=>toggles.filter(([,box])=>box.checked).map(([key])=>key);
  const choices=h('fieldset',{class:'cl-choices'},h('legend',null,t('검사할 항목','Scan categories')),
    toggles.map(([key,box])=>h('label',{class:'cl-toggle'},box,groups[key][0])));
  const item = (label,node)=>h('label',{class:'cl-option'},label,node);
  const body = h('div',{class:'cl-settings'},item(age,days),item(size,large),
    choices,
    h('p',null,t('크기가 같은 파일을 이 기기에서 바이트 단위로 대조합니다. 파일당 128 MiB, 총 1 GiB 이내에서 비교합니다.',
      'Files of the same size are compared byte by byte on this device. Up to 128 MiB each and 1 GiB of reads in total.')),
    h('h4',null,t('분류 기준','Rules')),
    h('ul',null,
      h('li',null,t('임시 파일과 캐시는 .tmp, .temp, .cache, 미리보기 정보와 지정된 렌더링 캐시만 분류합니다.',
        'Temporary files, .cache files, thumbnail data and known rendering caches.')),
      h('li',null,t('미완료 다운로드, 로그, 설치 파일, 중복 사본, 대용량 파일은 한 개씩 선택합니다.',
        'Select partial downloads, logs, installers, duplicates and large files individually.')),
      h('li',null,t('최근 수정한 파일은 남깁니다. 보호 경로, 개발 폴더, 인증 정보 등은 검사에서 제외할 수 있습니다.',
        'Recent files are kept. Protected paths, development folders and credentials may be skipped.'))));
  const dialog=modal({title:t('검사 기준','Scan rules'),body,actions:[
    {label:t('취소','Cancel'),value:null},
    {label:t('적용','Apply'),value:()=>({days:+days.value,largeMB:+large.value,enabled:enabled()}),primary:true},
  ]});
  const apply=dialog.box.querySelector('.btn-primary');
  const refresh=()=>{
    const active=enabled();
    apply.disabled=!active.length;
    large.disabled=!active.includes('large');
  };
  choices.addEventListener('change',refresh);
  refresh();
  return dialog;
}

export function confirmAction(mode, rows, folder, demo, apps=false) {
  const caution = {
    hold:t('선택한 폴더 안의 ‘'+HOLDING+'’에 복사하고 내용을 대조한 뒤 원래 위치에서 지웁니다. 수정일과 파일 속성이 바뀔 수 있습니다. 이동만으로 디스크 여유 공간이 늘지는 않습니다.',
      'Copies are checked in “'+HOLDING+'” inside this folder before originals are removed. Timestamps and file attributes may change. Moving alone does not free disk space.'),
    restore:t('같은 이름의 파일이 있으면 덮어쓰지 않습니다. 복원한 파일은 수정일과 속성이 달라질 수 있습니다.',
      'Existing files are never overwritten. Restored timestamps and attributes may differ.'),
    purge:t('선택한 보관 파일을 휴지통을 거치지 않고 영구 삭제합니다. 복원할 수 없습니다. 필요한 파일은 먼저 다른 위치에 보관하세요.',
      'The selected held files will be permanently deleted without using the trash. This cannot be undone. Back up anything you need first.'),
  };
  const key = t('삭제','DELETE');
  const partial=rows.some(e=>/\.(?:part|partial|crdownload|download)$/i.test(e.file.name));
  const closed = (apps || partial) && !demo && mode!=='purge' ? h('input',{type:'checkbox',class:'cl-closed'}):null;
  const input = h('input',{class:'inp cl-confirm-word',autocomplete:'off',spellcheck:false});
  const body = h('div',{class:'cl-confirm'},
    h('strong',null,text(folder),' · ',count(rows.length),' · ',fmtBytes(sumBytes(rows))),
    h('p',null,demo ? t('예시 목록에서만 실행합니다. 기기의 파일은 바뀌지 않습니다.','Simulation only. No files on your device will change.') : caution[mode]),
    partial && !demo ? h('p',null,t('이동하면 다운로드를 이어받지 못할 수 있습니다. 미완료 파일은 보관함에서 복원만 할 수 있습니다.',
      'Moving a partial download may prevent resuming it. Held partial downloads are restore-only.')):null,
    mode==='restore' && !demo && rows.some(e=>!e.canPurge) ? h('p',null,t('직접 보관한 파일인지 확인하세요. 외부에서 받은 보관함의 내용은 신뢰할 수 없습니다.',
      'Only restore files you held yourself. An outside source could have modified the holding folder.')):null,
    closed ? h('label',{class:'cl-toggle'},closed,t('관련 앱을 종료했습니다. 임시·캐시 위치의 보관함은 운영체제나 앱이 비울 수 있습니다.',
      'I closed the related apps. The OS or app may clear holding folders in cache and temporary locations.')):null,
    h('ol',null,rows.map(row=>h('li',null,text(row.path),' · ',fmtBytes(row.file.size)))),
    mode==='purge' ? h('label',null,t('확인하려면 ‘삭제’를 입력하세요.','Type DELETE to confirm.'),input):null);
  const dialog = modal({title:labels[mode],body,actions:[]});
  const cancel = button(t('취소','Cancel'),()=>dialog.close(false));
  const go = button(labels[mode],()=>dialog.close(true),'cl-accept '+(mode==='purge'?'btn-danger':'btn-primary'));
  dialog.box.append(h('div',{class:'modal-foot'},cancel,go));
  if (closed) {
    go.disabled=true;
    closed.onchange=()=>go.disabled=!closed.checked;
  }
  if (mode==='purge') {
    go.disabled=true;
    input.addEventListener('input',()=>go.disabled = input.value!==key);
    input.focus();
  } else cancel.focus();
  return dialog;
}

// In-memory files let people exercise the complete review, move and restore flow.
export function examples() {
  const folders = [
    ['Cache/GPUCache/data_2',2700,85],['미리보기/Thumbs.db',145,46],
    ['편집/PDF_render.tmp',5600,64],['편집/preview.temp',740,45],
    ['다운로드/연수 자료.zip.crdownload',3450,110],['기록/convert.log',85,63],
    ['설치/ViewerSetup.msi',4300,75],['수업/관찰 기록.pdf',410,93],
    ['다운로드/관찰 기록 (1).pdf',410,85],['정리 중.tmp',94,2],['수업/탐구 계획.docx',603,48],
  ];
  return folders.map(([path,kb,age],i)=>{
    const data = new Uint8Array(kb*1000);
    data[0] = i===8 ? 7 : i;
    const file = new File([data],path.split('/').at(-1),{lastModified:Date.now()-age*86400000});
    return {path,file};
  });
}
