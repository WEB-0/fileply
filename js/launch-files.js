// The OS sends one launch per "Open with Fileply" selection. Keep handles
// transient and never pass a partial set to a tool if a read is denied.
export function listenForLaunchFiles(queue, { shelf, canOpen, openSelection, notify, locale, onLaunch }) {
  if (typeof queue?.setConsumer !== 'function') return;
  const messages = {
    ko: ['파일을 작업 파일에 추가했어요. 현재 작업은 그대로 유지됩니다.',
      '선택한 파일을 모두 열 수 없어 추가하지 않았어요. 파일 접근 권한을 확인하고 다시 선택하세요.'],
    en: ['Added to Work files. Your current task is unchanged.',
      'No files were added. Check access to all selected files and try again.'],
    ja: ['作業ファイルに追加しました。現在の作業はそのままです。',
      'すべてのファイルを開けなかったため、追加しませんでした。アクセス権を確認して再度選択してください。'],
    'zh-CN': ['已添加到工作文件。当前任务保持不变。',
      '无法打开所有选中的文件，因此未添加任何文件。请检查访问权限并重试。'],
    'zh-TW': ['已加入工作檔案。目前的工作保持不變。',
      '無法開啟所有選取的檔案，因此未加入任何檔案。請檢查存取權限後再試一次。'],
  };
  const [added, failed] = messages[locale] || messages.en;
  let pending = Promise.resolve();
  queue.setConsumer(params => {
    if (!params.files?.length) return;
    onLaunch?.();
    // A second launch must not overtake a slow first one in a reused window.
    pending = pending.then(async () => {
      // Keep thousands of Explorer handles from starting I/O at once.
      const handles = Array.from(params.files);
      if (handles.some(h => h?.kind !== 'file' || typeof h.getFile !== 'function'))
        throw Error('Expected file handles');
      const files = [];
      const batchSize = 8;
      for (let offset = 0; offset < handles.length; offset += batchSize) {
        const batch = handles.slice(offset, offset + batchSize);
        const read = await Promise.all(batch.map(handle => handle.getFile()));
        if (read.some(file => !(file instanceof File))) throw Error('Expected files');
        files.push(...read);
      }
      // Recheck after I/O. The user may already have picked a tool or typed.
      const show = !shelf.selection.length && canOpen();
      // Notify subscribers once, without briefly mixing a new batch into the
      // user's selection or resetting the home file-type filter.
      shelf.remember(files, false, [], { selected:show });
      if (show) openSelection();
      else notify(added, 'info', 5600);
    }).catch(() => notify(failed, 'warn', 7500));
    return pending;
  });
}
