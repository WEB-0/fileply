import { workerTask } from '../js/core/task.js';

// CAD and Rhino decoders allocate a WASM heap per worker. Release it both
// when leaving the viewer and when replacing a model that is still opening.
export async function decodeInWorker(url, input, signal) {
  signal?.throwIfAborted();
  let cancel;
  try {
    const result = await workerTask(url, input, {
      onCleanup(fn) {
        cancel = fn;
        signal?.addEventListener('abort', cancel, { once:true });
      },
    }).catch(() => {
      signal?.throwIfAborted();
      throw Error('cad');
    });
    if (result.failure) throw Error(result.failure);
    return result;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}
