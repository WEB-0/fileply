import { h } from '../core/dom.js';
import { uiText } from '../lang.js';
import { baseName, describeError, fmtBytes, outputNames, tick, UserError } from '../core/files.js';
import { mountSimpleTool } from '../core/ui.js';
import { limitField } from '../core/pdf-limit.js';
import { all, packageLimit, readPackage, savePackage, t, tooLarge } from './_hm-package.js';
import { textGroups, replaceText } from './_hm-text.js';
import { collectAssets, compressDocument, embedded, finishAssets } from './_hm-assets.js';
import { mergeDocuments, pageCount, splitDocument } from './_hm-sections.js';

const accept = '.hwp,.hwpx';
const outputNote = t('HWP는 HWPX로 변환합니다. 편집 가능한 사본을 열어 서식과 쪽 배치를 확인하세요.',
  'HWP is converted to HWPX. Check formatting and page layout in the editable copy.');
const common = { accept, multiple:true, canStop:true };
const modes = {
  compress: {
    action:t('한글 용량 줄이기','Compress Hangul documents'),
    saving:true,
    options:[
      { id:'level', type:'seg', label:t('그림 품질','Image quality'), default:'balanced', choices:[
        ['clear',t('선명하게','High')], ['balanced',t('균형','Balanced')], ['small',t('작게','Small')], ['target',t('목표 용량','By size')],
      ] },
      { ...limitField(o=>o.level === 'target',true),
        label:t('파일당 목표 용량','Target size per file'),
        hint:t('500KB는 0.5로 입력하세요. 사진을 줄여도 목표를 넘으면 초과량을 표시합니다.',
          'Enter 0.5 for 500 KB. If shrinking photos is not enough, the excess size is shown.') },
      ...[ ['clear',2400], ['balanced',1800], ['small',1280] ].map(([level,max]) => ({
        type:'note', showIf:o=>o.level === level,
        label:t('긴 쪽 최대 ','Longest edge up to ') + max + t('px · JPEG와 PNG만 줄입니다.',' px · JPEG and PNG only.'),
      })),
    ],
    note:t('더 작아진 그림만 교체합니다. 용량이 줄지 않으면 원본을 유지합니다.',
      'Only smaller images replace the originals. If the document is already smaller, you get the original.'),
  },
  replace: {
    action:t('한글 사본 일괄 만들기','Create edited copies'),
    options:[
      {id:'find', type:'text', label:t('찾을 내용','Find'), placeholder:t('여의도중학교','Fileply School')},
      {id:'replace', type:'text', label:t('바꿀 내용','Replace with'), placeholder:t('여의도중학교 정보부','Fileply School IT Team')},
      {id:'remove',type:'check',default:false,showIf:o=>!o.replace,
        label:t('바꿀 내용이 비어 있으면 찾은 글자 삭제','Delete matches if the replacement is blank')},
    ],
    note:t('대소문자와 띄어쓰기를 구분합니다. 본문과 표에서 일치하는 문구를 모두 바꿉니다. 그림 속 글자는 제외합니다.',
      'Matches exact spelling, case and spacing in document text and tables. Text in pictures is excluded.'),
  },
  extract: {
    action:t('그림·표 추출하기','Extract images and tables'),
    options:[{id:'extract',type:'select',label:t('추출할 항목','Extract'),default:'both',choices:[
      ['both',t('그림과 표','Images and tables')],['images',t('그림만','Images only')],['tables',t('표만','Tables only')],
    ]}],
    note:t('문서에 포함된 JPEG·PNG·GIF·BMP·TIFF·WebP를 그대로 꺼냅니다. 표는 Excel 파일 하나에 표별 시트로 저장됩니다.',
      'Extracts embedded JPEG, PNG, GIF, BMP, TIFF and WebP files. Tables go into one Excel workbook with a sheet for each table.'),
  },
  merge: {
    action:t('한글 문서 합치기','Merge Hangul documents'), min:2,
    options:[{type:'note',label:t('목록의 순서대로 문서마다 새 구역에서 시작합니다. 번호나 화살표로 순서를 바꾸세요.',
      'Each document starts a new section. Use the numbers or arrows to reorder files.')}],
    note:t('첫 문서의 문서 정보를 사용합니다. 쪽 수나 글자가 달라지면 저장을 중단합니다.',
      'Uses document properties from the first file. Stops if the page count or text changes.'),
  },
  split: {
    action:t('선택한 쪽 저장하기','Save selected pages'),
    options:[
      {id:'pages',type:'pages',label:t('저장할 쪽','Pages to keep'),
        hint:t('비우면 전체를 선택합니다. 모든 문서에 같은 범위를 적용합니다.',
          'Leave blank for all pages. The range applies to each document.')},
      {id:'split',type:'select',label:t('저장 방식','Save as'),default:'each',choices:[
        ['each',t('한 쪽씩 나누기','One file per page')],['together',t('선택한 쪽을 한 문서로','Keep selected pages together')],
      ]},
    ],
    note:t('Fileply가 계산한 쪽을 기준으로 나눕니다. 여러 쪽에 걸친 표나 그림은 함께 선택하세요.',
      'Uses page boundaries calculated by Fileply. Select tables or images that span multiple pages together.'),
  },
};

function matches(text,find,replace) {
  const edits = [];
  if (find) for (let i=text.indexOf(find);i>=0;i=text.indexOf(find,i+find.length)) {
    if (edits.length >= 100000) throw tooLarge();
    edits.push({start:i,end:i+find.length,value:replace});
  }
  return edits;
}

async function changedCopy(pkg,opts) {
  const find = opts.find || '', replacement = opts.replace || '';
  if (!find.trim() || find === replacement)
    throw new UserError(t('찾을 문구와 새 문구를 다르게 입력하세요.', 'Enter a search phrase and a different replacement.'));
  if (!replacement && !opts.remove) throw new UserError(t('바꿀 내용을 입력하거나 삭제를 선택하세요.',
    'Enter a replacement or confirm deletion.'));
  let count = 0, length = 0;
  for (const section of pkg.sections) {
    count += replaceText(section, text => {
      const edits = matches(text,find,replacement);
      length += edits.length * replacement.length;
      if (length > 5000000) throw tooLarge();
      return edits;
    });
  }
  if (!count) return { name:pkg.file.name, blob:pkg.file, note:t('일치하는 문구가 없어 원본을 유지했습니다.',
    'No matches. Kept the original file.') };
  return { name:baseName(pkg.file.name)+'_edited.hwpx', bytes:await savePackage(pkg), note:t('바꾼 곳 ','Replacements: ') + count };
}

// Retain only small previews. Repeated typing must not repeatedly unzip files.
const summaries = new WeakMap();
async function summarize(file,mode) {
  const withText = mode === 'replace', withPages = mode === 'merge' || mode === 'split';
  if (!withPages && file.size > 20 * 1024**2) return fmtBytes(file.size);
  const prev = summaries.get(file);
  if (prev && (!withText || prev.withText) && (!withPages || prev.withPages)) return prev.promise;
  const promise = readPackage(file).then(async pkg=>({
    pages:withPages ? await pageCount(pkg) : 0,
    tables:pkg.sections.reduce((n,s)=>n+all(s,'tbl').length,0),
    images:embedded(pkg).length,
    texts:withText ? pkg.sections.flatMap(section=>textGroups(section).map(g=>g.map(n=>n.data).join(''))) : [],
  }));
  summaries.set(file,{withText,withPages,promise});
  try { return await promise; }
  catch (error) { summaries.delete(file); throw error; }
}

async function preview({files,opts,ctx}) {
  const rows = [];
  for (const file of files.slice(0,5)) {
    if (ctx?.active === false) return;
    const data = await summarize(file,opts.mode);
    let description;
    if (typeof data === 'string') description = data;
    else if (opts.mode === 'replace' && opts.find?.trim()) {
      let count = 0, example;
      for (const text of data.texts) {
        const edits = matches(text,opts.find,'');
        count += edits.length;
        if (edits.length && !example) {
          const {start,end} = edits[0];
          example = text.slice(Math.max(0,start-18),start) + '【' + (opts.replace || (opts.remove ? '∅' : opts.find)) +
            '】' + text.slice(end,end+18);
        }
      }
      description = t('일치하는 곳 ','Matches: ') + count + (example ? '\n' + example : '');
    } else description = t('그림 ','Images: ') + data.images + ' · ' + t('표 ','Tables: ') + data.tables;
    if (data.pages) description = uiText`${data.pages}쪽 · ${description}`;
    rows.push(file.name+'\n'+description);
  }
  if (files.length > rows.length) rows.push('…');
  return h('div',{class:'cv-textprev'},h('pre',null,rows.join('\n\n')));
}

async function run({files,opts={},progress=()=>{},signal}) {
  const mode = opts.mode || 'compress';
  if (!Object.hasOwn(modes,mode) || !files.length) throw new UserError(t('한글 문서를 선택하세요.', 'Select Hangul documents.'));
  if (files.reduce((n,f)=>n+f.size,0)>packageLimit) throw tooLarge();
  const step = (f, label) => {
    if (signal?.aborted) throw new DOMException('Stopped','AbortError');
    progress(f,label);
  };
  if (mode === 'merge') return mergeDocuments(files,f=>step(f,modes.merge.action));
  const state = { images:[], tables:[], area:0 };
  let outputs = [], total = 0, generated = 0;
  for (const [i,file] of files.entries()) {
    const update = f=>step((i+f)/files.length,(i+1)+' / '+files.length+' · '+file.name);
    update(0);
    await tick();
    try {
      const pkg = await readPackage(file);
      total += pkg.size;
      if (total > packageLimit) throw tooLarge();
      if (mode === 'compress') outputs.push(await compressDocument(pkg,opts,update));
      if (mode === 'replace') outputs.push(await changedCopy(pkg,opts));
      if (mode === 'extract') await collectAssets(pkg,opts.extract,state,update);
      if (mode === 'split') {
        const parts = await splitDocument(pkg,opts,update);
        generated += parts.reduce((n,o)=>n+o.bytes.length,0);
        if (generated > packageLimit) throw tooLarge();
        outputs.push(...parts);
      }
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw new UserError(file.name+' — '+describeError(err));
    }
  }
  if (mode === 'extract') outputs = await finishAssets(state);
  const names = outputNames(outputs);
  step(1,t('저장 준비 완료','Ready to save'));
  return outputs.map((o,i)=>({...o,name:names[i]}));
}

export default {
  ...common, run,
  help:[
    t('HWP 또는 HWPX를 선택합니다. 원본 파일은 그대로 유지됩니다.',
      'Choose HWP or HWPX files. Original files are kept intact.'),
    t('작업 설정과 파일 순서를 확인한 뒤 실행하세요.', 'Check the options and file order, then run the tool.'),
    t('완성한 사본을 개별 파일이나 ZIP으로 받으세요.', 'Download the copies separately or as a ZIP.'),
  ],
  mount(root,ctx) {
    const mode = ctx.preset?.mode || 'compress';
    const config = modes[mode];
    const apply = fn => args=>fn({...args,opts:{...args.opts,mode}});
    mountSimpleTool(root,{
      ...common, ...config, run:apply(run), preview:apply(preview),
      dropTitle:t('한글 문서를 선택하세요','Choose Hangul documents'),
      dropHint:'HWP · HWPX',
      note:config.note + (mode === 'extract' ? '' : ' ' + outputNote),
      resultNote:mode === 'extract' ? '' : outputNote,
    },ctx);
  },
};
