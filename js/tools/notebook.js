import { h, t, fill, layout, row, panel, hint, btn, field } from './_studio.js';
import { confirmBox } from '../core/dom.js';
import { download, safeName } from '../core/files.js';
import { esc, frameHtml } from './_cv-print.js';
function database() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pdf-studio-notes', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('notes', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function run(db, action) {
  return new Promise((resolve, reject) => {
    const tr = db.transaction('notes', 'readwrite'),
      req = action(tr.objectStore('notes'));
    tr.oncomplete = () => resolve(req.result);
    tr.onabort = () => reject(tr.error);
  });
}
function clean(node) {
  if (node.nodeType === 3) return esc(node.nodeValue);
  const tag = node.localName;
  if (tag === 'input' && node.type === 'checkbox')
    return '<input type="checkbox"' + (node.checked ? ' checked' : '') + '>';
  if (tag === 'br') return '<br>';
  if (tag === 'img' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(node.getAttribute('src')))
    return '<img src="' + node.getAttribute('src') + '" alt=""/>';
  const body = Array.from(node.childNodes, clean).join('');
  return [
    'p',
    'div',
    'b',
    'strong',
    'i',
    'em',
    'ul',
    'li',
    'ol',
    'u',
    'h2',
    'blockquote',
    'table',
    'tbody',
    'tr',
    'td',
    'th',
  ].includes(tag)
    ? '<' + tag + '>' + body + '</' + tag + '>'
    : body;
}
function restore(html) {
  const temp = document.createElement('template');
  temp.innerHTML = html;
  return clean(temp.content);
}
export default {
  help: [
    t(
      '저장 버튼으로 이 브라우저에 보관합니다. 내보내기로 별도 사본을 만드세요.',
      'Save to this browser and export a separate copy.',
    ),
  ],
  async mount(root, ctx) {
    const db = await database();
    ctx.onCleanup(() => db.close());
    let revision = 0,
      session = 0;
    let id = null,
      dirty = false,
      media = [],
      urls = [];
    const title = h('input', { class: 'inp', 'aria-label': t('메모 제목','Note title'), placeholder: t('제목', 'Title'), maxLength: 90 });
    const area = h('div', {
      contentEditable: 'true',
      role: 'textbox',
      'aria-label': t('메모 본문', 'Note body'),
      'aria-multiline': 'true',
      style: { minHeight: '235px', lineHeight: '1.7', outlineOffset: '5px', overflowWrap: 'anywhere' },
    });
    const state = hint(''),
      list = h('div', { class: 'form' }),
      files = h('div', { class: 'form' }),
      search = h('input', { type: 'search', class: 'inp', 'aria-label':t('저장한 메모 검색', 'Search notes'), placeholder: t('저장한 메모 검색', 'Search notes') });
    function change() {
      revision++;
      dirty = true;
      state.textContent = t('저장 전', 'Unsaved');
    }
    area.oninput = area.onchange = title.oninput = change;
    area.onpaste = (e) => {
      e.preventDefault();
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    };
    area.ondrop = (e) => e.preventDefault();
    const command = (s, key) => {
      const b = btn(s, () => {
        area.focus();
        document.execCommand(key);
        change();
      });
      b.onmousedown = (e) => e.preventDefault();
      return b;
    };
    function mediaList() {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls = [];
      fill(files);
      media.forEach((item, i) => {
        const src = URL.createObjectURL(item);
        urls.push(src);
        files.append(
          panel(
            row(
              btn(item.name, () => download(item, item.name)),
              btn('×', () => {
                media.splice(i, 1);
                change();
                mediaList();
              }),
            ),
            /^(video|audio)\//.test(item.type)
              ? h(item.type.split('/')[0], { controls: true, src, style: { width: '100%' } })
              : null,
          ),
        );
      });
    }
    async function switchTo(note) {
      if (
        dirty &&
        !(await confirmBox(
          t('메모 바꾸기', 'Switch note'),
          t('저장하지 않은 수정을 버릴까요?', 'Discard unsaved edits?'),
        ))
      )
        return;
      session++;
      id = note?.id || null;
      title.value = note?.title || '';
      area.innerHTML = restore(note?.html || '');
      media = note?.media?.slice() || [];
      mediaList();
      dirty = false;
      state.textContent = '';
    }
    async function refresh() {
      const notes = await run(db, (s) => s.getAll());
      const filtered = notes.filter((n) =>
        (n.title + ' ' + n.text).toLowerCase().includes(search.value.toLowerCase()),
      );
      fill(
        list,
        filtered.sort((a, b) => b.updated - a.updated).map((n) => btn(n.title, () => switchTo(n), id === n.id)),
      );
    }
    search.oninput = refresh;
    const save = btn(
      t('저장', 'Save'),
      async () => {
        const active = session,
          seq = revision;
        const key = id || crypto.randomUUID(),
          html = clean(area);
        const next = {
          id: key,
          title: title.value.trim() || t('제목 없음', 'Untitled'),
          html: Array.from(area.childNodes, clean).join(''),
          text: area.textContent,
          updated: Date.now(),
          media: media.slice(),
        };
        save.disabled = true;
        try {
          await run(db, (s) => s.put(next));
        } finally {
          save.disabled = false;
        }
        if (active !== session) return;
        id = key;
        if (seq === revision && html === clean(area) && next.text === area.textContent) {
          dirty = false;
          state.textContent = t('이 브라우저에 저장됨', 'Saved in this browser');
        }
        await refresh();
      },
      true,
    );
    const remove = btn(t('삭제', 'Delete'), async () => {
      if (!id || !(await confirmBox(t('메모 삭제', 'Delete note'), title.value, t('삭제', 'Delete'), true)))
        return;
      await run(db, (s) => s.delete(id));
      dirty = false;
      await switchTo();
      await refresh();
    });
    const pen = h('canvas', {
        width: 800,
        height: 260,
        style: {
          width: '100%',
          background: '#fff',
          border: '1px solid #aaa',
          touchAction: 'none',
          borderRadius: '8px',
        },
      }),
      g = pen.getContext('2d');
    function draw(e) {
      const b = pen.getBoundingClientRect();
      const x = ((e.clientX - b.left) * 800) / b.width,
        y = ((e.clientY - b.top) * 260) / b.height;
      if (e.type === 'pointerdown') {
        pen.setPointerCapture(e.pointerId);
        g.beginPath();
        g.moveTo(x, y);
      } else if (pen.hasPointerCapture(e.pointerId)) {
        g.lineWidth = 3;
        g.lineCap = 'round';
        g.lineTo(x, y);
        g.stroke();
      }
    }
    pen.onpointerdown = pen.onpointermove = draw;
    function insert(src) {
      area.append(h('div', null, h('img', { src, alt: '' })));
      change();
    }
    const checkbox = btn(t('할 일', 'Checklist'), () => {
      area.append(
        h(
          'div',
          null,
          h('input', { type: 'checkbox', 'aria-label': t('완료', 'Done') }),
          ' ' + t('새 할 일', 'New task'),
        ),
      );
      change();
    });
    const addTable = btn(t('표 넣기', 'Insert table'), () => {
      const table = h(
        'table',
        null,
        h(
          'tbody',
          null,
          Array.from({ length: 3 }, () =>
            h(
              'tr',
              null,
              Array.from({ length: 3 }, () => h('td', null, h('br'))),
            ),
          ),
        ),
      );
      area.append(table, h('div', null, h('br')));
      change();
    });
    const attach = h('input', { type: 'file', multiple: true, style: { width: '100%' } });
    attach.onchange = async () => {
      for (const f of attach.files) {
        if (/^image\/(png|jpeg|webp)$/.test(f.type)) {
          const reader = new FileReader();
          const key = session;
          reader.onload = () => {
            if (key === session) insert(reader.result);
          };
          reader.readAsDataURL(f);
        } else {
          media.push(f);
          change();
        }
      }
      attach.value = '';
      mediaList();
    };
    const exportNote = btn(t('사본 받기', 'Export'), async () => {
      const name = safeName(title.value || 'note');
      const html = frameHtml({
        title: name,
        css: 'body{font:17px/1.7 system-ui;max-width:44em;margin:3em auto}img{max-width:100%}table{border-collapse:collapse;width:100%}td{border:1px solid;padding:6px}',
        body: '<h1>' + esc(name) + '</h1>' + Array.from(area.childNodes, clean).join(''),
      });
      if (!media.length) return download(new Blob([html], { type: 'text/html' }), name + '.html');
      const { zipOutputs } = await import('../core/files.js');
      const zip = await zipOutputs([
        { name: 'index.html', blob: new Blob([html]) },
        ...media.map((blob, i) => ({ name: i + 1 + '-' + safeName(blob.name), blob })),
      ]);
      download(zip, name + '.zip');
    });
    fill(
      root,
      layout(
        panel(
          h(
            'style',
            null,
            '.studio-paper img{max-width:100%;background:white}.studio-paper{white-space:pre-wrap;background:#ffffff8f;border:1px solid var(--line);padding:14px;border-radius:14px;box-shadow:inset 0 1px 2px #1c355c12}.studio-paper:empty:before{content:attr(aria-label);color:#808080}.studio-paper table{width:100%;table-layout:fixed;border-collapse:collapse}.studio-paper td{border:1px solid #999;padding:6px}',
          ),
          title,
          row(
            command(t('굵게', 'Bold'), 'bold'),
            command(t('기울임', 'Italic'), 'italic'),
            command(t('밑줄', 'Underline'), 'underline'),
            command(t('목록', 'List'), 'insertUnorderedList'),
            checkbox,
            addTable,
          ),
          area,
          h(
            'details',
            null,
            h('summary', null, t('펜으로 그리기', 'Draw')),
            pen,
            row(
              btn(t('그림 넣기', 'Insert drawing'), () => {
                insert(pen.toDataURL());
                g.clearRect(0, 0, 800, 260);
              }),
              btn(t('지우기', 'Clear'), () => g.clearRect(0, 0, 800, 260)),
            ),
          ),
          field(t('그림·녹음·첨부', 'Images, media & attachments'), attach),
          files,
          row(save, exportNote, remove),
          state,
        ),
        panel(
          btn(t('새 메모', 'New note'), () => switchTo()),
          hint(
            t(
              '직접 저장하세요. 사이트 데이터를 지우면 메모도 사라집니다.',
              'Save before leaving. Clearing site data removes notes.',
            ),
          ),
          search,
          list,
        ),
      ),
    );
    area.className = 'studio-paper';
    await refresh();
    ctx.onCleanup(() => urls.forEach((u) => URL.revokeObjectURL(u)));
  },
};
