import { h, fill } from '../core/dom.js';
import { english, localize } from '../lang.js';
import { describeError, outputNames, safeName, baseName } from '../core/files.js';
import { createJob, runJobs } from './_batch.js';
const t = (ko, en) => (english ? localize(en) : ko);

export async function distinctDirectories(src, dest) {
  return (
    !(await src.isSameEntry(dest)) && (await src.resolve(dest)) === null && (await dest.resolve(src)) === null
  );
}

// Directory access lasts only for the current tab. Never persist handles,
// names or prior results. One result folder per run, one input in memory.
export async function scan({ src, dest, settings, group, seen, stop, progress, transform }) {
  const entries = [];
  for await (const handle of src.values()) {
    if (stop()) break;
    if (handle.kind === 'file' && !handle.name.startsWith('.')) entries.push(handle);
    if (entries.length > 10000)
      throw new Error(t('한 폴더에 파일 1만 개까지 가능해요.', 'Use up to 10,000 files per folder.'));
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const counts = { done: 0, skipped: 0, failed: 0 },
    errors = [],
    positions = new Map();
  for (const item of entries) {
    if (stop()) break;
    try {
      const file = await item.getFile(),
        type = group(file);
      const pattern = settings.groups[type];
      if (!pattern?.length) {
        counts.skipped++;
        continue;
      }
      const i = positions.get(type) || 0;
      positions.set(type, i + 1);
      const key = [file.size, file.lastModified].join('/');
      if (seen.get(file.name) === key) {
        counts.skipped++;
        continue;
      }
      const job = createJob(file);
      job.target = pattern[i % pattern.length];
      if (!job.formats.includes(job.target)) {
        counts.skipped++;
        continue;
      }
      progress(file.name);
      await runJobs([job], {
        stopped: stop,
        update() {},
        dpi: settings.dpi,
        limitMB: settings.limitMB,
        transform,
      });
      if (stop()) break;
      if (job.error || !job.outputs.length) throw new Error(job.error || t('결과 없음', 'Empty output'));
      const names = outputNames(job.outputs);
      // A unique subfolder also keeps multipage output together across retries.
      const target = await dest.getDirectoryHandle(
        safeName(Array.from(baseName(file.name)).slice(0, 36).join('')) +
          '-' +
          crypto.randomUUID().slice(0, 12),
        { create: true },
      );
      for (const [j, result] of job.outputs.entries()) {
        const handle = await target.getFileHandle(names[j], { create: true });
        if ((await handle.getFile()).size > 0) throw new Error(t('같은 이름이 있어요.', 'Output exists.'));
        const writer = await handle.createWritable();
        await result.blob.stream().pipeTo(writer);
      }
      seen.set(file.name, key);
      counts.done++;
    } catch (error) {
      if (error.name === 'NotAllowedError') throw error;
      counts.failed++;
      if (errors.length < 5) errors.push(item.name + ' · ' + describeError(error));
    }
  }
  const stillHere = new Set(entries.map((e) => e.name));
  if (!stop()) for (const name of seen.keys()) if (!stillHere.has(name)) seen.delete(name);
  return { ...counts, errors };
}

// A watch belongs to this tab, not to the tool that started it. Keep only
// handles, a settings snapshot and timestamps. Do not retain sample files.
let activeWatch = false;
const watchEvents = new EventTarget();
function watchFolder(src, dest, settings, group) {
  if (activeWatch) return;
  let cancelled = false,
    running = false,
    timer,
    folder,
    saved = 0;
  const seen = new Map();
  const label = h('span', { role: 'status' });
  const now = h(
    'button',
    { type: 'button', class: 'btn btn-sm', onclick: check },
    t('지금 확인', 'Check now'),
  );
  const stop = h('button', { type: 'button', class: 'btn btn-sm', onclick: cancel }, t('중지', 'Stop'));
  const banner = h(
    'section',
    { class: 'watch-status', 'aria-label': t('폴더 자동 변환', 'Folder watch') },
    h('strong', null, t('폴더 자동 변환', 'Folder watch')),
    label,
    now,
    stop,
  );
  document.getElementById('app').before(banner);
  function setActive(value) {
    activeWatch = value;
    watchEvents.dispatchEvent(new Event('change'));
  }
  function finish(message) {
    clearTimeout(timer);
    window.removeEventListener('pagehide', cancel);
    if (message) {
      label.textContent = message;
      now.remove();
      stop.textContent = t('닫기', 'Close');
      stop.onclick = () => banner.remove();
    } else banner.remove();
    setActive(false);
  }
  function cancel() {
    cancelled = true;
    clearTimeout(timer);
    if (!running) {
      finish();
      return;
    }
    stop.disabled = true;
    label.textContent = t('현재 파일 처리 후 중지', 'Stopping after this file');
  }
  async function check() {
    if (running || cancelled) return;
    clearTimeout(timer);
    running = now.disabled = true;
    label.textContent = t('확인 중…', 'Checking…');
    let failure;
    try {
      if (!folder) {
        if (!(await distinctDirectories(src, dest)))
          throw new Error(t('입력과 저장 폴더를 분리하세요.', 'Choose separate input and output folders.'));
        if (cancelled) return;
        folder = await dest.getDirectoryHandle('Fileply-' + crypto.randomUUID().slice(0, 12), {
          create: true,
        });
      }
      const result = await scan({
        src,
        dest: folder,
        settings,
        group,
        seen,
        stop: () => cancelled,
        progress: () => {},
      });
      if (cancelled) return;
      saved += result.done;
      if (result.failed) throw new Error(result.errors[0]);
      label.textContent = t('저장 ', 'Saved ') + saved + t('개 · 새 파일 대기 중', ' · Waiting for changes');
      timer = setTimeout(check, 30000);
    } catch (error) {
      failure = t('자동 변환 중지 · ', 'Watch stopped · ') + describeError(error);
    } finally {
      running = now.disabled = false;
      if (cancelled || failure) finish(cancelled ? null : failure);
    }
  }
  window.addEventListener('pagehide', cancel);
  setActive(true);
  void check();
}

export function folderPanel(ctx, read, group, setBusy) {
  if (typeof window.showDirectoryPicker !== 'function') return null;
  let src,
    dest,
    session,
    disposed = false,
    working = false;
  const status = h('p', { role: 'status', class: 'hint' });
  const errors = h('ul', { class: 'hint' });
  const choose = (label, mode) =>
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm',
        async onclick() {
          try {
            const dir = await window.showDirectoryPicker({ mode, id: 'fileply-' + mode });
            if (disposed || session) return;
            if (mode === 'read') src = dir;
            else dest = dir;
            this.textContent = label + ' · ' + dir.name;
            refresh();
            status.textContent = '';
          } catch (e) {
            if (e.name !== 'AbortError') status.textContent = describeError(e);
          }
        },
      },
      label,
    );
  const from = choose(t('입력 폴더', 'Input folder'), 'read');
  const to = choose(t('저장 폴더', 'Output folder'), 'readwrite');
  const repeat = h('input', { type: 'checkbox' });
  const stop = h(
    'button',
    { type: 'button', class: 'btn btn-sm', hidden: true, onclick: end },
    t('폴더 작업 중지', 'Stop folder jobs'),
  );
  function end() {
    if (session) session.cancelled = true;
    if (working) {
      stop.disabled = true;
      return;
    }
    session = null;
    stop.hidden = true;
    from.disabled = to.disabled = repeat.disabled = start.disabled = stop.disabled = false;
    start.hidden = false;
    if (!disposed) setBusy(false);
  }
  const start = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm',
      disabled: true,
      async onclick() {
        const settings = read();
        if (!src || !dest || !settings || session || disposed) return;
        if (activeWatch) return;
        if (repeat.checked) {
          status.textContent = '';
          fill(errors, []);
          watchFolder(src, dest, settings, group);
          return;
        }
        const state = (session = { cancelled: false }),
          seen = new Map();
        const stopped = () => disposed || state.cancelled || session !== state;
        start.hidden = true;
        stop.hidden = false;
        from.disabled = to.disabled = repeat.disabled = true;
        setBusy(true);
        let folder,
          completed = 0;
        async function pass() {
          if (stopped()) return;
          working = true;
          try {
            if (!folder) {
              if (!(await distinctDirectories(src, dest)))
                throw new Error(
                  t(
                    '서로 포함되지 않는 별도 폴더를 골라 주세요.',
                    'Choose separate folders that do not contain each other.',
                  ),
                );
              if (stopped()) return;
              folder = await dest.getDirectoryHandle('Fileply-' + crypto.randomUUID().slice(0, 12), {
                create: true,
              });
            }
            const result = await scan({
              src,
              dest: folder,
              seen,
              settings,
              group,
              stop: stopped,
              progress: (name) => {
                status.textContent = name;
              },
            });
            completed += result.done;
            status.textContent =
              t('저장 ', 'Saved ') +
              completed +
              t('개 · 이번에 건너뜀 ', ' · Skipped this pass ') +
              result.skipped +
              t(' · 실패 ', ' · Failed ') +
              result.failed +
              ' · ' +
              folder.name;
            fill(
              errors,
              result.errors.map((msg) => h('li', null, msg)),
            );
            state.cancelled = true;
          } catch (e) {
            status.textContent = e.message || describeError(e);
            state.cancelled = true;
          } finally {
            working = false;
            if (stopped()) end();
          }
        }
        await pass();
      },
    },
    t('현재 설정으로 폴더 변환', 'Run with current settings'),
  );
  function refresh() {
    if (!session) {
      start.disabled = activeWatch || !(src && dest);
      from.disabled = to.disabled = repeat.disabled = activeWatch;
    }
  }
  watchEvents.addEventListener('change', refresh);
  refresh();
  ctx.onCleanup(() => {
    watchEvents.removeEventListener('change', refresh);
    disposed = true;
    end();
    src = dest = null;
  });
  return h(
    'details',
    { class: 'folder-run' },
    h('summary', null, t('폴더 일괄 변환·반복 실행', 'Convert a folder or watch for changes')),
    h(
      'p',
      { class: 'hint' },
      t(
        '현재 목록의 종류별 출력 형식과 해상도, 파일당 한도를 적용해요. 입력 폴더 바로 안의 파일을 이름순으로 읽어 새 폴더에 각각 저장해요. 쪽 범위와 ZIP 한도는 적용하지 않아요.',
        'Uses current formats per type, DPI and file limits. Processes top-level files in name order into new folders. Page ranges and ZIP limits are ignored.',
      ),
    ),
    h('div', null, from, to),
    h(
      'label',
      null,
      repeat,
      t(
        ' 다른 도구에서도 계속 변환 · 이 탭에서 30초마다 새 파일과 수정된 파일을 확인해요. 새로고침하거나 탭을 닫으면 중지돼요.',
        ' Keep watching across tools. Checks for new and changed files every 30 seconds in this tab. Reload or close the tab to stop.',
      ),
    ),
    h('div', null, start, stop),
    status,
    errors,
  );
}
