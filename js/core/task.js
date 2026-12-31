import { english, localize } from '../lang.js';
import { UserError } from './files.js';
import { LibError } from './libs.js';

/** The third argument for workerTask when a signal is what ends it. */
export const stopOn = signal => signal && { onCleanup: stop => signal.addEventListener('abort', stop, { once: true }) };

// One worker per conversion. Termination also releases the WASM heap.
export function workerTask(url, input, ctx, timeout = 120000, progress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(url);
    const cancel = () => finish(reject, new UserError(english ? localize('Conversion stopped.') : '변환을 중지했습니다.'));
    const timer = setTimeout(cancel, timeout);
    function finish(done, result) {
      clearTimeout(timer);
      worker.terminate();
      done(result);
    }
    worker.onmessage = ({ data }) => {
      if (typeof data.progress === 'number') return progress?.(data.progress);
      if (data.error) finish(reject, new UserError(english ? localize(data.error[1]) : data.error[0]));
      else finish(resolve, data);
    };
    // A worker that could not be downloaded fires an event without a message.
    worker.onerror = event => event.message === undefined ? finish(reject, new LibError(String(url))) : cancel();
    ctx?.onCleanup?.(cancel);
    worker.postMessage(input);
  });
}
