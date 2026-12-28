import { english, localize } from './lang.js';

const t = (ko,en) => english ? en : ko;

// Only extract explicit units. Reject ranges, unrelated words and ambiguous
// numbers rather than opening a tool with a silently guessed limit.
function parseGoal(query) {
  const q = query.normalize('NFKC').toLowerCase().trim();
  if (q.length > 160) return null;
  const merge = /합치|합쳐|묶어|하나로|한\s*(개|파일)|\b(merge|combine|one pdf|single pdf)\b/.test(q);
  const each = /각각|마다|개별|파일당|\b(each|per file|separately)\b/.test(q);
  const size = q.match(/(\d+(?:\.\d+)?)\s*(kb|mb|킬로바이트|메가바이트|메가)/);
  if (!size) {
    // Explicit Hangul destinations belong to the editable HWPX tools.
    if (/한글/.test(q) && !/pdf/.test(q)) return null;
    if (/^(?:(?:두|여러|모든|전체|전부|하나로|파일|문서|한글|pdf|을|를|한|개|로|다|모두)\s*)+합치(?:기|고)$/.test(q) ||
        /^(merge|combine) (?:two |all |these )?(?:files|documents|pdfs)(?: into (?:one|a single)(?: pdf)?)?$/.test(q))
      return { merge:true, pdf:/pdf/.test(q) };
    if (/^(용량\s*줄이기|압축|compress|reduce size)$/.test(q)) return { reduce:true };
    return null;
  }
  const rest = q.replace(size[0], '').replace(/\b(hwpx?|pdf|photos?|images?|jpg|jpeg|png|files?|merge|combine|into|under|below|limit|maximum|max|reduce|size|compress|each|per|separately|one|single|to|all|a|and)\b/g,'')
    .replace(/사진|이미지|파일당|파일|두|문서|한글|하나로|합치기|합쳐서|합쳐|합치고|줄이기|줄여줘|줄여|낮추기|압축|용량|이하|이내|맞추기|목표|최대|각각|마다|개별|모두|전부|전체|으로|로|을|를|씩|한|개|다|에|pdf|jpg|png/g,'').trim();
  if (rest || (merge && each)) return null;
  const kb = Number(size[1]) * (/^(kb|킬로)/.test(size[2]) ? 1 : 1000);
  const rounded = Math.round(kb);
  if (rounded < 1 || rounded > 10000000 || Math.abs(kb-rounded) > 1e-8) return null;
  return { merge, each, kb:rounded, hangul:/한글|hwpx?/.test(q), pdf:/pdf/.test(q), image:/사진|이미지|photo|image|jpg|jpeg|png/.test(q) };
}

// Return null for ordinary catalog search and [] for a recognized goal that
// has no compatible action. Never add an action outside the caller's scope.
export function goalResults(tools, query, files = []) {
  const goal = parseGoal(query);
  if (!goal) return null;
  const find = id => tools.find(tool => tool.id === id);
  const result = [];
  const add = (id, title, settings) => {
    const tool = find(id);
    if (tool) result.push({ ...tool, title, settings });
  };
  const onlyHangul = files.length > 0 && files.every(f=>/\.hwpx?$/i.test(f.name));
  if (!goal.kb && goal.merge) {
    if (onlyHangul && !goal.pdf && find('hwp-merge')) result.push(find('hwp-merge'));
    if (find('merge')) return [...result,find('merge')];
    if (find('workflow')) add('workflow',t('PDF 한 개로 합치기','Combine into one PDF'),
      { product:'custom', number:false, compress:false, format:'pdf' });
    return result;
  }
  const singleKind = find('compress') || find('image-compress') || find('hwp-manage');
  if (goal.reduce && (!files.length || singleKind)) return null;
  const kb = goal.kb || 5000;
  const limitMB = kb / 1000;
  const label = kb < 1000 ? kb + ' KB' : limitMB + ' MB';
  if (!goal.pdf && !goal.image && !goal.merge && (goal.hangul || onlyHangul)) {
    add('hwp-manage', localize(t('한글 파일마다','Each Hangul document')) + ' · ' + label, { level:'target', limitMB });
    return result;
  }
  const combine = () => add('workflow', t('PDF 한 개로 합치기','Combine into one PDF') + ' · ' + label,
    { product:'bounded', limitMB });
  const preferCombined = files.length > 1 && !goal.each && (!goal.image || goal.pdf);
  if (goal.merge || preferCombined) combine();
  if (!goal.merge) {
    if (!goal.image) add('compress', t('PDF 파일마다','Each PDF') + ' · ' + label, { mode:'target', limitMB });
    if (!goal.pdf && kb <= 20000) add('image-compress', t('사진 한 장마다','Each image') + ' · ' + label,
      { mode:'target', target:kb });
    if (!goal.each && (!goal.image || goal.pdf) && !preferCombined && (files.length !== 1 || !singleKind || (goal.pdf && !find('compress'))))
      combine();
  }
  return result;
}
