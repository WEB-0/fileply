// 한글 문서 편집 — rhwp 편집기(hwp-editor/)를 같은 사이트의 iframe으로 열고 파일은 여기서 관리합니다.
import { bindSaveShortcut, confirmBox, fill, h, icon, toast } from '../core/dom.js';
import { baseName, describeError, download, extOf, fmtBytes, readBytes } from '../core/files.js';
import { shelf } from '../core/shelf.js';
import { dropzone } from '../core/ui.js';
import { english, locale, localize } from '../lang.js';

const t = (ko, en) => english ? localize(en) : ko;
const accept = '.hwp,.hwpx';
const types = { hwp: 'application/x-hwp', hwpx: 'application/hwp+zip' };
const NOTICES = 'https://github.com/WEB-0/fileply/blob/main/THIRD_PARTY_NOTICES.md';
const external = (href, ...label) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, ...label);
const button = (label, onclick, cls = '', glyph) =>
  h('button', { type: 'button', class: 'btn btn-sm ' + cls, onclick }, glyph && icon(glyph), h('span', null, label));

const credit = () => h('p', { class: 'he-credit' }, t('편집기: ', 'Editor: '),
  external('https://github.com/edwardkim/rhwp', 'rhwp'), ' 0.9.3 (Edward Kim, MIT) · ',
  external(NOTICES, t('오픈소스 라이선스', 'Open-source licenses')));

async function mount(root, ctx) {
  const host = h('div', { class: 'he' });
  root.append(host);

  // The 30 MB editor is not part of the signed desktop workspace.
  if (window.fileplyDesktop === true) {
    fill(host, h('div', { class: 'panel empty' }, h('h3', null, t('브라우저에서 편집하세요', 'Edit in your browser')),
      h('p', null, t('한글 편집기는 용량이 커서 앱에 포함하지 않았습니다. 브라우저에서 연 뒤 파일을 다시 선택하세요.',
        'The Hangul editor is too large for the app. Open it in your browser and choose the file again.')),
      h('a', { class: 'btn btn-primary', href: 'https://fileply.kr/?lang=' + locale + '#/hwp-edit', target: '_blank', rel: 'noopener' },
        t('브라우저에서 열기', 'Open in browser'))), credit());
    return;
  }

  let current = null;
  function close() {
    clearInterval(current?.timer);
    current?.studio?.destroy();
    current = null;
  }
  ctx.hasUnsavedChanges = () => !!current?.dirty;
  function onLeave(e) { if (current?.dirty) { e.preventDefault(); e.returnValue = ''; } }
  // Back returns to the start screen and asks first when there are unsaved edits.
  let entry = false;
  function hold() {
    if (entry) return;
    entry = true;
    history.pushState(null, '');
  }
  function onBack() {
    if (!entry) return;
    entry = false;
    if (!current?.ready) return start();
    hold();
    leave();   // asks the editor first, which knows what was typed just now
  }
  window.addEventListener('beforeunload', onLeave);
  window.addEventListener('popstate', onBack);
  ctx.onCleanup(() => {
    window.removeEventListener('beforeunload', onLeave);
    window.removeEventListener('popstate', onBack);
    close();
  });
  bindSaveShortcut(ctx, host, () => !!current?.ready, () => save(current.format));

  function start() {
    close();
    if (entry) { entry = false; history.back(); }
    fill(host,
      dropzone({ accept, title: t('편집할 한글 문서를 선택하세요', 'Choose a Hangul document to edit'),
        hint: t('HWP·HWPX의 글자, 서식, 표를 고칩니다. 원본 파일은 그대로 둡니다.', 'Edit text, formatting and tables in HWP or HWPX. Your original stays unchanged.'),
        onFiles: files => open(files[0]) }),
      h('div', { class: 'he-new' }, button(t('새 문서로 시작', 'Start a blank document'), () => open(null), '', 'plus')),
      credit());
  }

  async function open(source) {
    close();
    hold();
    const name = source?.name ?? t('새 문서', 'New document') + '.hwpx';
    const format = extOf(name) === 'hwp' ? 'hwp' : 'hwpx';
    const other = format === 'hwp' ? 'hwpx' : 'hwp';
    const state = h('span', { class: 'he-state', role: 'status' });
    const saveButtons = [
      button(t(other.toUpperCase() + '로 저장', 'Save as ' + other.toUpperCase()), () => save(other)),
      button(t(format.toUpperCase() + '로 저장', 'Save as ' + format.toUpperCase()), () => save(format), 'btn-primary', 'download'),
    ];
    const frame = h('div', { class: 'he-frame' });
    const wait = h('div', { class: 'he-wait' }, h('div', { class: 'spinner' }),
      h('p', null, t('편집기를 여는 중… 처음에는 약 10MB를 받습니다.', 'Opening the editor… The first visit downloads about 10 MB.')));
    const session = current = { source, name, format, state, saveButtons, dirty: false, ready: false, saving: false, savedSeq: 0 };
    setState(session, '');
    for (const b of saveButtons) b.disabled = true;
    fill(host, h('section', { class: 'he-room' },
      h('div', { class: 'he-bar' }, h('strong', { title: name }, name), state,
        button(t('닫기', 'Close'), leave, 'btn-ghost he-close'), h('div', { class: 'he-save' }, saveButtons)),
      frame, wait));
    try {
      const { createStudio } = await import('../../hwp-editor/sdk/index.js');
      const url = new URL('hwp-editor/index.html', document.baseURI);
      url.searchParams.set('chrome', 'embed');
      url.searchParams.set('lang', english ? 'en' : 'ko');
      const studio = await createStudio(frame, { studioUrl: url.href, handshakeTimeoutMs: 15000, requestTimeoutMs: 180000 });
      if (current !== session) return studio.destroy();
      session.studio = studio;
      studio.element.title = t('한글 문서 편집기', 'Hangul document editor');
      const page = studio.element.contentDocument;
      // Canvas text does not trigger font downloads by itself.
      await Promise.allSettled(['400', '700'].map(weight => page.fonts.load(weight + ' 16px 함초롬바탕', '가1')));
      const bytes = source ? await readBytes(source)
        : new Uint8Array(await (await fetch(new URL('hwp-editor/blank.hwpx', document.baseURI))).arrayBuffer());
      wait.hidden = true;   // 암호 입력 등 편집기의 안내창을 볼 수 있어야 합니다.
      await studio.loadFile(bytes, name);
      if (current !== session) return;
      const opened = await studio.getSaveProtectionState();
      session.savedSeq = opened.changeSeq;
      session.ready = true;
      for (const b of saveButtons) b.disabled = false;
      setState(session, source ? t('원본', 'Original') : t('새 문서', 'New document'));
      if (opened.requiresPasswordForSave) toast(locked(), 'warn', 7000);
      page.addEventListener('keydown', e => {
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.isComposing) return;
        if (e.key.toLowerCase() !== 's' && e.code !== 'KeyS') return;
        e.preventDefault();
        if (!e.repeat) save(format);
      }, true);
      session.timer = setInterval(() => refresh(session), 700);
    } catch (error) {
      if (current !== session) return;
      if (/열기가 취소/.test(String(error?.message))) return start();   // 암호 입력을 취소한 경우
      console.error(error);
      toast(navigator.onLine === false || /timeout|fetch|import|wbindgen/i.test(String(error?.message))
        ? t('편집기를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도하세요.', 'Could not load the editor. Check your connection and try again.')
        : session.studio ? t('한글 문서를 열지 못했습니다. 파일이 손상되었거나 지원하지 않는 형식일 수 있습니다.', 'Could not open this Hangul document. It may be damaged or in an unsupported format.')
          : describeError(error), 'error', 7000);
      start();
    }
  }

  function setState(session, text) {
    session.state.textContent = text;
    session.state.classList.toggle('dirty', session.dirty);
  }

  // The editor has no change event for typing, only a counter.
  async function refresh(session) {
    if (session.saving) return;
    const seq = (await session.studio.getSaveProtectionState().catch(() => null))?.changeSeq;
    if (seq == null || session.saving || current !== session || session.dirty || seq === session.savedSeq) return;
    session.dirty = true;
    setState(session, t('저장 전', 'Unsaved'));
  }

  const locked = () => t('암호가 걸린 문서는 여기서 저장할 수 없습니다. 한글에서 암호를 해제한 뒤 다시 여세요.',
    'Password-protected documents cannot be saved here. Remove the password in Hangul first.');

  async function save(kind) {
    const session = current;
    if (!session?.ready || session.saving) return;
    session.saving = true;
    for (const b of session.saveButtons) b.disabled = true;
    try {
      const before = await session.studio.getSaveProtectionState();
      if (before.requiresPasswordForSave) return toast(locked(), 'warn', 7000);
      const bytes = await (kind === 'hwp' ? session.studio.exportHwp() : session.studio.exportHwpx());
      const check = kind === 'hwp' ? await session.studio.exportHwpVerify().catch(() => null) : null;
      if (current !== session) return;
      const out = baseName(session.name) + (session.source ? t('_수정', '_edited') : '') + '.' + kind;
      const file = new File([bytes], out, { type: types[kind] });
      download(file, out);
      shelf.remember([file], true, [session.source]);
      // Keep edits made while exporting marked as unsaved.
      session.savedSeq = before.changeSeq;
      session.dirty = false;
      setState(session, t('사본 저장함', 'Copy saved') + ' · ' + fmtBytes(file.size));
      if (check && !check.recovered) toast(t('저장한 HWP의 쪽 수가 화면과 다릅니다. HWPX로도 저장해 비교하세요.',
        'The saved HWP has a different page count. Save an HWPX copy and compare them.'), 'warn', 7000);
      else toast(t('사본을 저장했습니다. 한글에서 쪽 배치를 확인하세요.', 'Copy saved. Check the page layout in Hangul.'), 'ok', 4000);
    } catch (error) {
      if (current === session) toast(describeError(error), 'error', 7000);
    } finally {
      session.saving = false;
      for (const b of session.saveButtons) b.disabled = false;
    }
  }

  let asking = false;
  async function leave() {
    if (asking) return;
    asking = true;
    const session = current;
    try {
      if (session?.ready) await refresh(session);
      if (session?.dirty && !await confirmBox(t('편집을 끝낼까요?', 'Close editor?'),
        t('저장하지 않은 편집 내용이 사라집니다.', 'Your unsaved edits will be lost.'), t('편집 끝내기', 'Close editor'), true)) return;
      if (current === session) start();
    } finally { asking = false; }
  }

  start();
  const first = ctx.initialFiles?.find(file => /\.hwpx?$/i.test(file.name));
  if (first) await open(first);
}

export default {
  help: [
    t('HWP·HWPX 파일을 고르거나 새 문서로 시작하세요.', 'Choose an HWP or HWPX file, or start a blank document.'),
    t('본문을 눌러 글자를 고치고 위쪽 도구로 서식과 표를 바꾸세요. 화면이 넓은 PC에서 쓰기 좋습니다.', 'Click the page to edit text. Use the toolbar for formatting and tables. A wide screen works best.'),
    t('HWP나 HWPX 사본으로 저장하고 한글에서 글꼴과 쪽 배치를 확인하세요. 저장하지 않고 닫으면 편집 내용이 사라집니다.', 'Save an HWP or HWPX copy and check fonts and pagination in Hangul. Closing without saving discards your edits.'),
  ],
  mount,
};
