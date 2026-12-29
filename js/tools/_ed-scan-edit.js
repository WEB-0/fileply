// OCR recognition is a view. Only changes made to individual lines belong to the undo stack.
import { h, fill } from '../core/dom.js';
import { describeError } from '../core/files.js';
import { defaultModel, modelChoices } from './_ocr-languages.js';
import { action, t } from './_ed-frame.js';

export function scanEditor(doc, st, refresh) {
  const latest = new Map(), versions = new Map();
  let pending, language = defaultModel, serial = 0, notice, activePanel;
  const page = () => st.pageNo;
  function scan(n) {
    const id = Object.keys(st.ocr[n] || {})[0];
    return id ? versions.get(id.split('-')[0]) : latest.get(n);
  }
  const changed = n => !!st.ocr[n];
  function stop() {
    const request = pending;
    pending = null;
    request?.controller.abort();
  }
  function leave() {
    stop();
    notice = activePanel = null;
  }
  function redrawStatus() {
    if (!activePanel?.isConnected || !pending) return;
    const label = activePanel.querySelector('.ed-ocr-progress');
    if (!label) return;
    const meter = label.querySelector('progress');
    const { fraction, message } = pending;
    if (fraction == null) meter.removeAttribute('value');
    else meter.value = fraction;
    label.querySelector('span').textContent = message + (fraction == null ? '' : ' ' + Math.round(fraction*100)+'%');
  }

  async function run(force = false) {
    const n = page();
    if (pending || changed(n) || st.changes[n] || (!force && scan(n))) return;
    notice = null;
    const controller = new AbortController();
    const job = pending = { controller, fraction:null, message:t('인식 엔진 준비 중…','Preparing OCR…') };
    const lang = language, {W,H} = st.sizes[n-1];
    refresh();
    try {
      const { recognizePage } = await import('./_ed-ocr.js');
      if (pending !== job) return;
      const found = await recognizePage(doc,n,{ lang,signal:controller.signal,
        progress(fraction,message) {
          if (pending !== job) return;
          job.fraction = fraction;
          job.message = message || t('글자 인식 중','Recognizing text');
          redrawStatus();
        }
      });
      if (pending !== job) return;
      if (!found.length) {
        notice = t('글자를 찾지 못했습니다. 인식 언어나 원본 해상도를 확인하세요.',
          'No text found. Check the language and scan resolution.');
      } else {
        const key = String(++serial);
        const lines = found.map((line,i)=>({...line,id:key+'-'+i,value:line.text,ink:line.color,bold:false}));
        const record = { W,H,lang,lines };
        latest.set(n,record);
        versions.set(key,record);
      }
    } catch (error) {
      if (pending === job && !controller.signal.aborted) notice = describeError(error);
    } finally {
      if (pending === job) { pending = null; refresh(); }
    }
  }
  function focus(line) {
    const hit = document.querySelector('.ed-stage .ed-ocr-hit[data-line="'+line.id+'"]');
    if (!hit) return;
    hit.scrollIntoView({block:'center',inline:'center'});
    hit.click();
  }
  function panel() {
    const n = page(), record = scan(n);
    const box = activePanel = h('div',{class:'ed-rec-panel ed-ocr-panel'});
    const note = text => h('p',{class:'ed-note'},text);
    const title = h('div',{class:'ed-panel-title'},t('OCR 수정','Edit scan'),h('span',null,n+t('쪽',' · page')));
    const locked = changed(n);
    const select = h('select',{class:'inp ed-ocr-lang',disabled:!!pending || locked,
      'aria-label':t('인식 언어','OCR language'),onchange:()=>{ language = select.value; }},
      modelChoices.map(([value,label])=>h('option',{value},label)));
    select.value = locked ? record.lang : language;
    box.append(title);
    if (st.changes[n]) {
      box.append(note(t('이 쪽에서 원문을 수정했습니다. OCR로 전환하려면 이 쪽의 원문 수정을 먼저 되돌려 주세요.',
        'Undo original text edits on this page before using OCR.')));
      return box;
    }
    box.append(h('label',{class:'ed-rec-setting'},t('인식 언어','Language'),select));
    if (pending) {
      box.append(h('div',{class:'ed-ocr-progress',role:'status'},h('span',null,pending.message),h('progress',{max:1})),
        action(t('인식 중지','Stop OCR'),()=>{stop();refresh();},'close','ed-command ed-ocr-stop',t('인식 중지','Stop OCR')),
        note(t('처음에는 글자 인식 자료를 내려받습니다. 인식 작업은 이 기기에서 진행됩니다.',
          'Language files are downloaded on first use. Recognition runs on this device.')));
      return box;
    }
    if (!locked) {
      const text = record ? t('이 쪽 다시 인식','Recognize again') : t('이 쪽 인식하기','Recognize this page');
      box.append(action(text,()=>run(true),'ocr','ed-command ed-ocr-run',text));
    }
    if (notice) box.append(h('p',{class:'ed-rec-issue',role:'alert'},notice));
    if (!record) {
      box.append(note(t('스캔한 쪽에서 글자를 찾은 뒤 표시된 줄을 눌러 수정하세요.',
        'Recognize the scanned page, then click an outlined line to edit it.')));
      return box;
    }
    const rows = record.lines;
    const updated = st.ocr[n] || {};
    const count = rows.filter(row=>row.confidence<70).length;
    box.append(note(t('표시된 줄을 눌러 고치세요. 주황색은 인식 결과를 확인할 줄입니다.',
      'Click a line to edit. Check the orange low-confidence lines.')),
      note(t('고친 쪽의 배경은 이미지로 저장하고 인식한 글자는 검색할 수 있게 넣습니다. 복잡한 배경은 사본을 확인하세요.',
        'Edited pages use an image background with searchable text. Check the copy for complex backgrounds.')));
    const labels = [t('전체','All')+' '+rows.length,t('확인','Review')+' '+count,t('수정','Edited')+' '+Object.keys(updated).length];
    const list = h('div',{class:'ed-ocr-lines'});
    const filters = h('div',{class:'ed-rec-filters'});
    function filter(index) {
      record.filter = index;
      Array.from(filters.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
      const chosen = rows.filter(row=>index===1 ? row.confidence<70 : index===2 ? updated[row.id] : true);
      fill(list,chosen.length ? chosen.map(row=>{
        const change = updated[row.id];
        const label = change ? change.text || t('삭제한 글자','Deleted text') : row.value;
        return h('button',{type:'button',title:label,onclick:()=>focus(row),
          class:'ed-rec-row'+(change?' edited':row.confidence<70?' low':'')},
          h('span',null,label),h('small',null,Math.round(row.confidence)+'%'));
      }) : note(t('해당하는 줄이 없습니다.','No matching lines.')));
    }
    labels.forEach((name,i)=>filters.append(h('button',{type:'button',onclick:()=>filter(i)},name)));
    filter(record.filter || 0);
    box.append(filters,list);
    return box;
  }
  function exportPages() {
    return Object.entries(st.ocr).map(([page,edits])=>({ ...scan(+page), n:+page, edits }));
  }
  return { run, leave, panel, scan, exportPages, busy:()=>!!pending };
}
