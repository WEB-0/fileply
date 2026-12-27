import { renameRules } from './rename-rules.js';
import { english, uiText, localize } from '../lang.js';
import { h, fill, icon, toast } from './dom.js';
import { byteLimit } from './pdf-limit.js';
import { nameSignals } from './share-review.js';
import { baseName, download, describeError, outputNames, safeName, zipOutputs } from './files.js';

const t = (ko,en) => english ? localize(en) : ko;

// Check the actual archive, including headers and Unicode names. Split at
// file boundaries so every part opens independently. Never cut a file in two.
export async function splitArchives(outputs, cap, pack = zipOutputs, active = () => true) {
  if (!Number.isSafeInteger(cap) || cap <= 0) throw new RangeError('Invalid ZIP limit');
  const names = outputNames(outputs);
  const items = outputs.map((item,i) => ({ ...item, name:names[i] }));
  const parts = [];
  async function fit(group) {
    if (!active()) return;
    const blob = await pack(group);
    if (!active()) return;
    if (blob.size <= cap) parts.push({blob, names:group.map(item=>item.name)});
    else if (group.length === 1) parts.push({oversize:group[0].name, size:blob.size});
    else {
      const middle = Math.ceil(group.length / 2);
      await fit(group.slice(0,middle));
      await fit(group.slice(middle));
    }
  }
  // Keep very large batches out of a single in-memory archive.
  let group = [], bytes = 0;
  for (const item of items) {
    if (group.length && bytes + item.blob.size > Math.max(cap * 2, 16_000_000)) {
      await fit(group);
      if (!active()) return [];
      group = []; bytes = 0;
    }
    group.push(item);
    bytes += item.blob.size;
  }
  if (group.length) await fit(group);
  return parts;
}

export function archiveControls(read, source, initialMB, replaceNames) {
  const count = read().length;
  const fallback = nameSignals(source || '').length ? 'Fileply' : baseName(source || uiText('결과')) + baseName(uiText('_결과.zip'));
  const zipName = h('input', { type:'text', class:'inp zip-name', value:fallback, maxLength:100,
    autocomplete:'off', spellcheck:false, oninput:reset });
  const stem = () => safeName(zipName.value.trim().replace(/\.zip$/i, '').trim() || fallback);
  const number = i => stem() + '-' + String(i+1).padStart(Math.max(2,String(count).length),'0');
  const caption = h('strong');
  const example = h('span',{class:'hint'});
  const warning = h('p',{class:'zip-name-warning',role:'status'});
  let previous;
  const undo = h('button',{type:'button',class:'btn btn-sm undo-names',hidden:true,onclick(){
    if (!previous) return;
    replaceNames(previous);
    clearUndo();
    apply.focus();
  }},t('이름 되돌리기','Undo rename'));
  function clearUndo() { previous = null; undo.hidden = true; }
  const apply = h('button',{type:'button',class:'btn btn-sm number-names',onclick(){
    previous = replaceNames(Array.from({length:count},(_,i)=>number(i)));
    undo.hidden = false;
  }},t('안의 파일에도 번호 붙이기','Number files inside'));
  const rules=renameRules(read,planned=>{
    previous=replaceNames(planned.map(baseName));
    names.open=true;
    undo.hidden=false;
    undo.focus();
  },t('이름 적용','Apply names'));
  const names = h('details',{class:'zip-names'},
    h('summary',null,t('ZIP 이름 변경','Rename ZIP'),caption),
    h('label',null,t('ZIP 파일명','ZIP name'),zipName),
    example,h('div',null,apply,undo));
  const controls=h('div',{class:'rename-controls'},names,rules.box);
  let revision = 0;
  const panel = h('div',{class:'zip-parts',role:'status'});
  const amount = h('input',{class:'inp zip-limit',type:'number',min:0.001,max:10000,step:0.001,
    placeholder:t('제한 없음','No limit'),value:initialMB ?? '',oninput:reset});
  const button = h('button',{class:'btn btn-primary btn-lg',type:'button',onclick:build});
  const direct=h('button',{type:'button',class:'btn btn-sm disk-zip',onclick:async()=>{
    const outputs=read(),seq=++revision;
    const active=()=>seq===revision&&el.isConnected;
    direct.disabled=button.disabled=true;
    try{
      const picker=window.showSaveFilePicker({suggestedName:stem()+'.zip',types:[{description:'ZIP',accept:{'application/zip':['.zip']}}]});
      const handle=await picker;
      const {streamZip}=await import('./disk-zip.js');
      const controller=new AbortController();
      const label=h('span',null,'0%');
      fill(panel,label,h('button',{type:'button',class:'btn btn-sm',onclick:()=>controller.abort()},t('중지','Stop')));
      await streamZip(outputs,handle,{active,signal:controller.signal,progress:f=>{label.textContent=Math.floor(f*100)+'%'}});
      if(active())fill(panel,t('저장 완료','Saved'));
    }catch(e){if(active())fill(panel,e?.name==='AbortError'?t('저장 취소','Save cancelled'):describeError(e));}
    finally{direct.disabled=button.disabled=false;}
  }},t('디스크에 바로 저장 (무압축 ZIP)','Save to disk (uncompressed ZIP)'));
  const el = h('div',{class:'result-all'},button,direct,
    h('label',{class:'zip-budget'},t('ZIP당 상한 (MB)','Per ZIP (MB)'),amount),controls,warning,panel);
  function reset() {
    revision++;
    direct.hidden=!!amount.value||typeof globalThis.showSaveFilePicker!=='function';
    rules.update();
    const archive = stem() + '.zip';
    caption.textContent = archive;
    example.textContent = t('번호를 붙이면 확장자는 유지하고 이름만 바꿔요. ', 'Numbering preserves extensions. ')
      + number(0) + ' … ' + number(count-1);
    warning.textContent = nameSignals(archive).length
      ? t('ZIP 이름에 번호나 이메일이 포함돼 있을 수 있어요.', 'The ZIP name may include a phone number, an ID or an email.') : '';
    fill(panel);
    fill(button, icon('download'), amount.value
      ? t('ZIP 크기 확인·나누기','Check & split ZIP')
      : uiText`모두 받기 (ZIP, ${read().length}개)`);
  }
  async function build() {
    if (button.disabled || !amount.reportValidity()) return;
    const seq = ++revision;
    const current = () => seq === revision && el.isConnected;
    const outputs = read();
    const base = stem() + '.zip';
    direct.disabled = button.disabled = true;
    try {
      if (!amount.value) {
        const blob = await zipOutputs(outputs);
        if (current()) download(blob,base);
        return;
      }
      const cap = byteLimit(amount.valueAsNumber);
      fill(panel,t('실제 ZIP 크기 확인 중…','Measuring ZIP files…'));
      const parts = await splitArchives(outputs,cap,zipOutputs,current);
      if (!current()) return;
      const count = parts.filter(part=>part.blob).length;
      let index = 0;
      fill(panel, parts.map(part=>{
        if (part.oversize) return h('p',{class:'note warn'},part.oversize+' · '+part.size.toLocaleString()+' B · '+
          t('이 파일만 넣어도 한도를 넘습니다. 개별 저장하거나 상한을 높이세요.',
            'Too large even by itself. Download separately or raise the limit.'));
        const name = count > 1 ? baseName(base)+'-'+String(++index).padStart(2,'0')+'.zip' : base;
        return h('button',{type:'button',class:'btn btn-sm',title:part.names.join('\n'),onclick:()=>download(part.blob,name)},
          icon('download'),name+' · '+part.names.length+t('개',' files')+' · '+part.blob.size.toLocaleString()+' B');
      }));
    } catch (e) {
      if (current()) { fill(panel); toast(describeError(e),'error'); }
    } finally { direct.disabled = button.disabled = false; }
  }
  reset();
  return {el,reset,clearUndo};
}
