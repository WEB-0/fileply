// File identities, including files with the same name, live only for this page.
export function makeShelf() {
  const entries = new Map();
  const order = new Set();
  const listeners = new Set();
  const notify = () => listeners.forEach(fn => fn());
  return {
    get rows() { return [...order]; },
    get size() { return entries.size; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    remember(files, result = false) {
      const fresh = [];
      for (const file of files) {
        if (!(file instanceof File) || entries.has(file)) continue;
        const row = { file, result, selected: true };
        order.add(row);
        fresh.push(row);
        entries.set(file, row);
      }
      if (fresh.length) {
        if (result) {
          const selected = new Set(fresh);
          for (const row of entries.values()) row.selected = selected.has(row);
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
      order.delete(entries.get(file));
      if (entries.delete(file)) notify();
    },
    clear() { entries.clear(); order.clear(); notify(); },
  };
}

export const shelf = makeShelf();
