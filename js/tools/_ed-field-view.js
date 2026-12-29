// Keep original widget definitions immutable and outside the document undo history.
// A single value can belong to several widgets, including widgets on other pages.
import { h, fill } from '../core/dom.js';
import { t, action } from './_ed-frame.js';
import { existingFields } from './_ed-existing.js';
import { renderPage } from '../core/pdf.js';
import { describeError } from '../core/files.js';
import { detectFields } from './_ed-detect.js';

function position({x,y,w,h}, {W,H}) {
  return {left:x/W*100+'%',top:y/H*100+'%',width:w/W*100+'%',height:h/H*100+'%'};
}
function overlap(a,b) {
  const w = Math.min(a.x+a.w,b.x+b.w) - Math.max(a.x,b.x);
  const h = Math.min(a.y+a.h,b.y+b.h) - Math.max(a.y,b.y);
  return w>0 && h>0 && w*h > .4*Math.min(a.w*a.h,b.w*b.h);
}

async function labelsAndWidgets(page) {
  const viewport = page.getViewport({scale:1});
  const items = [], widgets = [];
  for (const a of await page.getAnnotations()) {
    if (a.subtype !== 'Widget' || !a.rect) continue;
    const [x,y,r,b] = viewport.convertToViewportRectangle(a.rect);
    widgets.push({x:Math.min(x,r),y:Math.min(y,b),w:Math.abs(r-x),h:Math.abs(b-y)});
  }
  for (const it of (await page.getTextContent()).items) {
    if (!it.str?.trim()) continue;
    const [a,b,,,x,y] = window.pdfjsLib.Util.transform(viewport.transform,it.transform);
    if (Math.abs(a)<Math.abs(b)) continue;
    const h = Math.hypot(a,b);
    items.push({text:it.str,x,y:y-.85*h,w:it.width,h});
  }
  return {items,widgets};
}

export function fieldView({doc,st,stage,scan,onReady,onFocus,onInput,onApply}) {
  let closed = false, revision = 0, review, warning;
  const pages = Array.from({length:doc.numPages},()=>[]);
  const inputs = h('div',{class:'ed-native-layer'});
  const candidates = h('div',{class:'ed-detect-layer'});
  stage.append(inputs,candidates);
  const value = o => Object.hasOwn(st.values,o.name) ? st.values[o.name] : o.initial;
  const fields = n => pages[n-1].map(o=>({...o,value:value(o)}));
  const current = () => st.pageNo;
  const ready = (async()=>{
    let data;
    try { data = await doc.getFieldObjects(); }
    catch { warning = t('일부 기존 양식을 확인하지 못했습니다.','Some existing fields could not be inspected.'); }
    if (closed) return;
    const entries = Object.values(data || {}).flat().filter(Boolean);
    const signed = entries.some(f=>f.type==='signature');
    const numbers = new Set(entries.filter(f=>Number.isInteger(f.page) && f.page>=0).map(f=>f.page+1));
    // Some producers omit the widget's page reference. Inspect the page annotations then.
    if (data === undefined || entries.some(f=>f.page == null || f.page<0)) {
      for (let n=1;n<=doc.numPages;n++) numbers.add(n);
    }
    const queue = [...numbers].filter(n=>n<=doc.numPages);
    for (let i=0; i<queue.length && !closed; i+=4) {
      await Promise.all(queue.slice(i,i+4).map(async n=>{
        try { pages[n-1] = await existingFields(doc,n); }
        catch { warning = t('일부 기존 양식을 확인하지 못했습니다.','Some existing fields could not be inspected.'); }
      }));
    }
    if (closed) return;
    st.signed = signed;
    if (signed || warning || pages.some(a=>a.length)) { sync(); onReady(); }
  })();

  function sync() {
    const n = current(), size = st.sizes[n-1];
    if (closed || !size) return;
    const enabled = ['select','detect','text'].includes(st.tool);
    const visible = pages[n-1].filter(o=>enabled || value(o)!==o.initial);
    const active = document.activeElement;
    const controls = visible.map(o=>{
      const check = o.kind==='checkbox';
      const props = { class:'ed-native', 'aria-label':o.name, title:o.name, dataset:{id:o.id},
        style:{...position(o,size),fontSize:Math.min(o.size,o.h*.78)*st.scale+'px'},
        disabled:!enabled,autocomplete:'off',spellcheck:false,
        required:o.required, onfocus:onFocus };
      const control = check ? h('input',{...props,type:'checkbox',checked:value(o)})
        : h(o.multiline?'textarea':'input',{...props,type:o.multiline?null:'text',value:value(o),
          placeholder:enabled ? o.name : '',maxLength:o.maxLen || 10000});
      control.addEventListener('input',()=>{
        const next = check ? control.checked : control.value;
        if (next===o.initial) delete st.values[o.name];
        else Object.defineProperty(st.values,o.name,{value:next,writable:true,enumerable:true,configurable:true});
        for (const other of inputs.children) {
          if (other!==control && other.title===o.name) other[check?'checked':'value'] = next;
        }
        onInput(o);
      });
      return control;
    });
    // Do not break IME composition or move the caret on a viewport resize.
    if (enabled && inputs.contains(active) && controls.some(c=>c.dataset.id===active.dataset.id)) {
      for (let i=0;i<controls.length;i++) inputs.children[i].style.cssText = controls[i].style.cssText;
    } else fill(inputs,controls);
  }
  function leave() {
    revision++;
    review = null;
    fill(candidates);
  }
  async function find() {
    leave();
    const token = revision, n = current(), size = st.sizes[n-1];
    review = { n, busy:true };
    onReady();
    let bitmap;
    try {
      await ready;
      if (closed || revision!==token) return;
      const page = await doc.getPage(n);
      const {items,widgets} = await labelsAndWidgets(page);
      if (closed || revision!==token) return;
      bitmap = await renderPage(doc,n,{dpi:144,maxPixels:4e6,annotationMode:window.pdfjsLib.AnnotationMode.DISABLE});
      if (closed || revision!==token) return;
      const reserved = widgets.concat(st.pages[n-1].filter(o=>o.type==='field'));
      const names = new Set([...pages.flat(),...st.pages.flat()].filter(o=>o.type==='field').map(o=>o.name));
      const textItems = scan.scan(n)?.lines.map(line=>({
        ...line,text:st.ocr[n]?.[line.id]?.text ?? line.text
      })) || items;
      const found = detectFields(bitmap,{...size,textItems}).filter(o=>!reserved.some(r=>overlap(o,r)));
      const rows = found.map((o,i)=>{
        const base = o.name || (o.kind==='checkbox' ? t('확인','Check') : t('입력칸','Field'));
        let name = base;
        for (let suffix=2;names.has(name);suffix++) name = base+suffix;
        names.add(name);
        return { o, pick:true, name, index:i };
      });
      review = { n, rows, suggestOCR:!textItems.length };
    } catch (e) {
      if (revision===token) review = { n, error:describeError(e) };
    } finally { if (bitmap) bitmap.width = bitmap.height = 0; }
    if (!closed && revision===token) onReady();
  }

  function panel() {
    const n = current(), size = st.sizes[n-1], count = pages[n-1].length;
    const note = text=>h('p',{class:'ed-note'},text);
    const box = h('div',{class:'ed-rec-panel ed-detect-panel'},
      h('div',{class:'ed-panel-title'},t('양식 인식','Find fields'),h('span',null,n+t('쪽',' · page'))),
      note(count ? t('기존 양식 ','Existing fields · ')+count+t('개를 불러왔습니다. 문서에서 바로 입력하세요.',' · Fill them on the page.') :
        t('사각형, 밑줄, 체크박스를 찾아 새 양식으로 만듭니다.','Find blank boxes, lines and checkboxes.')));
    if (warning) box.append(note(warning));
    if (review?.n !== n || review.error) {
      if (review?.error) box.append(note(review.error));
      const label = t('빈칸 찾기','Find blanks');
      box.append(action(label,find,'scan','ed-command ed-detect-find',label));
      return box;
    }
    if (review.busy) { box.append(note(t('빈칸을 찾는 중…','Finding blanks…'))); return box; }
    const {rows} = review;
    fill(candidates);
    if (!rows.length) {
      box.append(note(t('추가할 빈칸을 찾지 못했습니다. 필요한 곳에 입력칸이나 체크박스를 직접 놓을 수 있습니다.',
        'No additional blanks found. You can place fields manually.')));
      return box;
    }
    const list = h('div',{class:'ed-detect-list'});
    const all = h('input',{type:'checkbox',checked:true,onchange:()=>{
      rows.forEach(row=>row.pick=all.checked);
      syncChoices();
    }});
    const add = h('button',{type:'button',class:'ed-detect-apply',onclick:()=>{
      const chosen = rows.filter(row=>row.pick);
      if (chosen.length) onApply(chosen.map(row=>({...row.o,name:row.name.trim()})));
    }});
    const issue = h('div',{class:'ed-rec-issue',role:'status'});
    const controls = rows.map(row=>{
      const {o,index} = row;
      const pick = h('input',{type:'checkbox','aria-label':t('선택 ','Select ')+(index+1),onchange:()=>{
        row.pick = pick.checked;
        syncChoices();
      }});
      const spot = h('button',{type:'button',class:'ed-detect-target',style:position(o,size),
        onclick:()=>{ row.pick = !row.pick; syncChoices(); item.scrollIntoView({block:'nearest'}); }},
        h('span',null,index+1));
      candidates.append(spot);
      const input = h('input',{type:'text',maxLength:100,value:row.name,autocomplete:'off',
        'aria-label':t('입력칸 이름 ','Name ')+(index+1),oninput:()=>{row.name=input.value;syncChoices();},
        onfocus:()=>{spot.scrollIntoView({block:'nearest',inline:'nearest'});spot.classList.add('focused');},
        onblur:()=>spot.classList.remove('focused')});
      const kind = h('select',{'aria-label':t('종류 ','Type ')+(index+1),onchange:()=>{o.kind = kind.value;}},
        h('option',{value:'text'},t('글자','Text')),h('option',{value:'checkbox'},t('체크','Check')));
      kind.value = o.kind;
      const item = h('div',{class:'ed-detect-row'},h('label',null,pick,index+1),input,kind);
      list.append(item);
      return {pick,spot,row};
    });
    function syncChoices() {
      const chosen = rows.filter(row=>row.pick);
      all.checked = chosen.length===rows.length;
      all.indeterminate = !!chosen.length && !all.checked;
      const invalid = chosen.some(row=>!row.name.trim());
      issue.textContent = invalid ? t('선택한 칸에 이름을 붙여 주세요.','Name the selected fields.') : '';
      add.disabled = !chosen.length || invalid;
      add.textContent = t('입력칸 추가','Add fields')+' ('+chosen.length+')';
      controls.forEach(({pick,spot,row})=>{
        pick.checked = row.pick;
        spot.title = (row.index+1)+' · '+row.name;
        spot.setAttribute('aria-label',spot.title);
        spot.setAttribute('aria-pressed',String(row.pick));
      });
    }
    syncChoices();
    box.append(note(t('문서의 번호를 눌러 선택을 바꾸고 이름과 종류를 확인하세요.',
      'Toggle a number on the page and check each name and type.')));
    if (review.suggestOCR) box.append(note(t('스캔본에서 칸 이름도 읽으려면 먼저 OCR 수정을 실행한 다음 양식 인식을 다시 여세요.',
      'For suggested field names, use Edit scan first and then reopen Find fields.')));
    box.append(h('label',{class:'ed-detect-all'},all,t('전체 선택','Select all'),' · ',rows.length),add,issue,list);
    return box;
  }
  return {ready, fields, all:()=>pages.flat().map(o=>({...o,value:value(o)})), sync, find, leave, panel,
    destroy(){closed=true;leave();inputs.remove();candidates.remove();}};
}
