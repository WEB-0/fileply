// 한 문서 안에서 도구와 패널을 전환한다. 편집 상태와 파일은 editor.js가 소유한다.
import { h, fill, icon, modal } from '../core/dom.js';
import { english, localize, uiText } from '../lang.js';

export const t = (ko, en) => english ? localize(en) : ko;
export const names = {
  select: uiText('선택'), source: t('원문 수정','Edit text'), text: t('글자 추가','Add text'),
  ocr: t('OCR 수정','Edit scan'), detect: t('양식 인식','Find fields'),
  pen: uiText('펜'), highlight: uiText('형광펜'), rect: uiText('사각형'), ellipse: uiText('타원'),
  line: uiText('선'), arrow: uiText('화살표'), check: uiText('✓ 표시'), circle: uiText('○ 표시'),
  cross: uiText('✕ 표시'), cover: uiText('가리개'), image: uiText('이미지'), sign: uiText('서명·도장'),
  date: uiText('날짜'), field: t('입력칸','Text field'), checkbox: t('체크박스','Checkbox'),
  measure: t('측정','Measure'), hand: t('손 도구','Pan'),
};
const symbols = { ocr:'ocr', detect:'scan', select:'cursor', source:'edit', text:'type', pen:'pen', highlight:'highlight', rect:'square',
  ellipse:'circle', line:'line', arrow:'arrow', check:'check', circle:'circle', cross:'close', cover:'eraser',
  image:'image', sign:'sign', date:'calendar', field:'form', checkbox:'check' };
export const hotkeys = { KeyV:'select', KeyE:'source', KeyT:'text', KeyP:'pen', KeyH:'highlight',
  KeyR:'rect', KeyO:'ellipse', KeyL:'line', KeyA:'arrow', KeyF:'field', KeyM:'measure', KeyG:'hand' };

function svg(path) {
  const result = icon('file');
  result.innerHTML = '<path d="' + path + '"/>';
  return result;
}
export function action(label, onclick, symbol, css = '', text = '') {
  return h('button', { type:'button', class:'ed-action ' + css, title:label, 'aria-label':label, onclick },
    typeof symbol === 'string' ? icon(symbol) : symbol, text || null);
}
export function shortcuts() {
  const rows = [
    ['V / G', t('선택 / 손 도구','Select / Pan')],
    ['E / T', t('원문 수정 / 글자 추가','Edit original / Add text')],
    ['P / H', t('펜 / 형광펜','Pen / Highlighter')], ['R / O', t('사각형 / 타원','Rectangle / Ellipse')],
    ['L / A', t('선 / 화살표','Line / Arrow')], ['F / M', t('입력칸 / 측정','Text field / Measure')],
    ['Shift + '+t('클릭','Click'), t('선택에 추가하거나 제외','Toggle an object')],
    ['Alt + '+t('끌기','Drag'),t('자동 맞춤 잠시 끄기','Temporarily disable snapping')],
    ['⌘/Ctrl + A', t('현재 쪽 전체 선택','Select all on page')],
    ['⌘/Ctrl + D',uiText('복제')], ['⌘/Ctrl + [ / ]',t('뒤로 / 앞으로','Send backward / Bring forward')],
    ['⌘/Ctrl + Z',uiText('되돌리기')],['⌘/Ctrl + Shift + Z',uiText('다시 하기')],
    ['⌘/Ctrl + S',uiText('저장하기')],['Esc',t('선택 해제 / 선택 도구','Deselect / Selection tool')],
  ];
  modal({ title:t('편집 단축키','Editor shortcuts'), body:h('div',{class:'ed-shortcuts'},
    rows.map(([key,label])=>h('div',null,label,h('kbd',null,key)))) });
}
export function buildFrame(u, st, handlers, strip) {
  const { pickTool, undo, redo, changeFile, save, goPage, setZoom, stepZoom, setPanel } = handlers;
  const tool = (id, picture, small = false) => {
    const key = Object.keys(hotkeys).find(k => hotkeys[k] === id);
    const btn = action(names[id], () => pickTool(id), picture || symbols[id], small ? 'ed-mini' : 'ed-tool',
      small ? '' : h('span', null, names[id]));
    if (key) btn.title += ' (' + key.slice(-1) + ')';
    btn.dataset.edTool = id;
    u.toolBtns[id] = btn;
    return btn;
  };
  const group = (title, ...items) => h('div', { class:'ed-group',role:'group','aria-label':title },
    h('div',{class:'ed-group-b'},items), h('span',{class:'ed-group-l'},title));
  const sep = () => h('i',{class:'ed-divider','aria-hidden':'true'});
  const hand = svg('M8 12V5a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6c0 5-3 8-7 8-3 0-5-1-7-4l-3-5c-1-2 1-3 2-2l3 3z');
  const ruler = svg('M3 16 16 3l5 5-13 13zM6 13l2 2m1-5 3 3m0-6 2 2m1-5 3 3');
  const bar = h('div',{class:'ed-ribbon',role:'group','aria-label':t('편집 도구','Editing tools')},
    tool('select'),tool('hand',hand),sep(),tool('source'),tool('ocr'),tool('text'),sep(),tool('pen'),tool('highlight'),
    group(uiText('도형'),...['rect','ellipse','line','arrow'].map(id=>tool(id,null,true))),
    group(uiText('표시'),...['check','circle','cross'].map(id=>tool(id,null,true))),
    tool('cover'),sep(),tool('image'),tool('sign'),tool('date'),sep(),tool('detect'),tool('field'),
    tool('checkbox',svg('M4 4h16v16H4zM8 12l3 3 5-6')),tool('measure',ruler));
  u.undo = action(uiText('되돌리기'),undo,'undo','ed-undo');
  u.redo = action(uiText('다시 하기'),redo,'redo','ed-redo');
  u.undo.title += ' (⌘/Ctrl + Z)'; u.redo.title += ' (⌘/Ctrl + Shift + Z)';
  u.save = action(uiText('저장하기'),save,'download','ed-save',h('span',null,uiText('저장하기')));
  u.save.setAttribute('aria-keyshortcuts','Control+S Meta+S');
  u.status = h('span',{class:'ed-state',role:'status'});
  u.pagesBtn = action(t('쪽 목록','Pages'),()=>setPanel('pages'),'sidebar','ed-pages-btn');
  u.propsBtn = action(t('속성','Properties'),()=>setPanel('props'),'sliders','ed-inspect-btn');
  u.layersBtn = action(t('레이어','Layers'),()=>setPanel('layers'),'layers','ed-layers-btn');
  const exit = action(t('편집기 닫기','Close editor'),changeFile,'arrowL','ed-exit');
  u.top = h('div',{class:'ed-bar'},
    h('div',{class:'ed-titlebar'},exit,
      h('div',{class:'ed-brand'},h('img',{src:'favicon.svg',width:25,height:25,alt:''}),'Fileply'),sep(),
      h('span',{class:'ed-name',title:st.file.name},st.file.name),u.status,h('span',{class:'ed-flex'}),
      u.undo,u.redo,sep(),action(t('단축키','Shortcuts'),shortcuts,'help','ed-help'),u.save),
    bar);
  u.pageLab = h('input',{class:'ed-page-number',type:'number',min:1,max:st.doc.numPages,value:1,
    'aria-label':t('쪽 번호','Page number'),onchange:()=>goPage(Math.round(+u.pageLab.value || st.pageNo)),
    onkeydown:e=>{ if(e.key==='Enter') u.pageLab.blur(); }});
  u.prev = action(uiText('앞쪽'),()=>goPage(st.pageNo-1),'arrowL');
  u.next = action(uiText('뒤쪽'),()=>goPage(st.pageNo+1),'arrowR');
  u.zoomLab = action(uiText('너비에 맞춤'),()=>setZoom('width'),null,'ed-zoom','100%');
  u.fitPage = action(t('한 쪽에 맞춤','Fit page'),()=>setZoom('page'),'shrink','ed-fit');
  u.snap = action(t('자동 맞춤','Snap to guides'),()=>{
    st.snap = !st.snap;
    u.snap.setAttribute('aria-pressed',String(st.snap));
  },'grid','ed-snap',h('span',null,t('자동 맞춤','Snap')));
  u.snap.setAttribute('aria-pressed',String(st.snap));
  u.line = h('span',{class:'ed-info'});
  u.nav = h('div',{class:'ed-nav'},u.pagesBtn,u.prev,u.pageLab,h('span',null,'/ '+st.doc.numPages),u.next,
    h('span',{class:'ed-flex'}),u.line,h('span',{class:'ed-flex'}),u.snap,sep(),
    action(uiText('작게'),()=>stepZoom(-1),'zoomOut'),u.zoomLab,action(uiText('크게'),()=>stepZoom(1),'zoomIn'),u.fitPage,
    sep(),u.propsBtn,u.layersBtn);
  u.props = h('div',{class:'ed-props'});
  u.layers = h('div',{class:'ed-layers'});
  const tab = (id,label,sym) => action(label,()=>setPanel(id,true),sym,'ed-tab',h('span',null,label));
  u.ptab = tab('props',t('속성','Properties'),'sliders');
  u.ltab = tab('layers',t('레이어','Layers'),'layers');
  u.inspector = h('aside',{class:'ed-inspector','aria-label':t('편집 패널','Inspector')},
    h('div',{class:'ed-tabs'},u.ptab,u.ltab,
      action(uiText('닫기'),()=>setPanel('close'),'close','ed-close')),u.props,u.layers);
  u.side = h('aside',{class:'ed-side','aria-label':t('쪽 목록','Pages')},
    h('div',{class:'ed-side-title'},t('페이지','Pages'),h('span',null,st.doc.numPages),
      action(uiText('닫기'),()=>setPanel('pages'),'close','ed-close')),strip.el);
  u.body = h('div',{class:'ed-body'},u.side,u.scroll,u.inspector);
  u.room = h('div',{class:'ed-room',role:'region','aria-label':t('PDF 편집기','PDF editor')},u.top,u.body,u.nav);
}

const aligns = [
  ['left','왼쪽','Left','M4 3v18M7 6h13v4H7zM7 14h8v4H7z'],
  ['center','가로 가운데','Center horizontally','M12 2v4m0 4v4m0 4v4M3 6h18v4H3zM7 14h10v4H7z'],
  ['right','오른쪽','Right','M20 3v18M4 6h13v4H4zM9 14h8v4H9z'],
  ['top','위쪽','Top','M3 4h18M6 7h4v13H6zM14 7h4v8h-4z'],
  ['middle','세로 가운데','Center vertically','M2 12h4m4 0h4m4 0h4M6 3h4v18H6zM14 7h4v10h-4z'],
  ['bottom','아래쪽','Bottom','M3 20h18M6 4h4v13H6zM14 9h4v8h-4z'],
  ['spaceX','가로 간격','Horizontal spacing','M3 3v18M21 3v18M9 6h6v12H9z'],
  ['spaceY','세로 간격','Vertical spacing','M3 3h18M3 21h18M6 9h12v6H6z'],
];
export function alignButtons(count, run) {
  return h('div',{class:'ed-aligns'},aligns.map(([id,ko,en,d])=>{
    const b = action(t(ko,en),()=>run(id),svg(d));
    b.dataset.align=id;
    b.disabled = id.startsWith('space') && count<3;
    return b;
  }));
}

export function layerList(target,list,selected,choose,toggle) {
  const top = target.scrollTop;
  const rows = list.slice().reverse().map(o=>{
    const kind = o.type==='mark' || o.kind==='checkbox' ? o.kind : o.hl ? 'highlight' : o.type;
    const title = o.text || o.name || names[kind];
    const pick = action(title,e=>choose(o,e.shiftKey||e.ctrlKey||e.metaKey),symbols[kind],
      'ed-layer-pick',h('span',null,title));
    pick.disabled = !!(o.hidden || o.locked);
    pick.setAttribute('aria-pressed',String(selected.has(o.id)));
    const lock = action(o.locked?t('잠금 해제','Unlock'):t('잠금','Lock'),()=>toggle(o,'locked'),
      o.locked?'lock':'unlock','ed-lock');
    lock.setAttribute('aria-pressed',String(!!o.locked));
    const eye = action(o.hidden?t('표시','Show'):t('숨기기','Hide'),()=>toggle(o,'hidden'),
      o.hidden ? svg('M3 3l18 18M10 5a10 10 0 0 1 11 7l-3 4M6 6l-4 6q6 10 14 5'):'eye','ed-eye');
    return h('div',{class:'ed-layer'+(selected.has(o.id)?' picked':'')+(o.hidden?' muted':'')},pick,lock,eye);
  });
  fill(target,h('div',{class:'ed-panel-title'},t('추가한 개체','Added objects'),h('span',null,list.length)),
    rows,h('p',{class:'ed-note'},rows.length?t('위쪽 개체가 앞에 놓입니다. 숨긴 개체는 PDF에 저장되지 않습니다.','Top items appear in front. Hidden items are excluded from export.'):
      t('이 쪽에 추가한 글자와 도형 등이 여기에 표시됩니다.','Text and shapes added to this page will appear here.')));
  target.scrollTop=top;
}
