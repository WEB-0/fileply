// File identities, including files with the same name, live only for this page.
export function makeShelf() {
  const entries = new Map();
  const order = new Set();
  const listeners = new Set();
  const notify = (selectionOnly = false) => listeners.forEach(fn => fn(selectionOnly));
  return {
    get rows() { return [...order]; },
    get size() { return entries.size; },
    // Selection events keep the tray checkboxes mounted so keyboard focus stays put.
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get selection() { return [...order].filter(row => row.selected).map(row => row.file); },
    select(files) {
      const chosen = new Set(files);
      for (const row of order) row.selected = chosen.has(row.file);
      notify(true);
    },
    sourceOf(file) { return entries.get(file)?.source?.file; },
    remember(files, result = false, sources = [], { selected = true } = {}) {
      const fresh = [];
      for (const [i, file] of Array.from(files).entries()) {
        if (!(file instanceof File) || entries.has(file)) continue;
        const row = { file, result, selected };
        const source = entries.get(sources[i]);
        if (result && source) row.source = source;
        order.add(row);
        fresh.push(row);
        entries.set(file, row);
      }
      if (fresh.length) {
        if (result && selected) {
          const chosen = new Set(fresh);
          for (const row of entries.values()) row.selected = chosen.has(row);
        }
        notify();
      }
    },
    rename(file, updated) {
      const row = entries.get(file);
      if (!row || row.file.name === updated.name) return;
      entries.delete(file);
      row.file = updated;
      entries.set(updated, row);
      notify();
    },
    remove(file) {
      const removed = entries.get(file);
      if (!removed) return;
      order.delete(removed);
      entries.delete(file);
      for (const row of order) if (row.source === removed) delete row.source;
      notify();
    },
    clear() { entries.clear(); order.clear(); notify(); },
  };
}

export const shelf = makeShelf();
