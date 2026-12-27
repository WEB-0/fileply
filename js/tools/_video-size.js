import { english } from '../lang.js';
import { confirmBox } from '../core/dom.js';
import { fmtBytes } from '../core/files.js';

export const largeVideo = file => file.size > 64 * 1024 ** 2;
export const transferLimit = 128 * 1024 ** 2;
export const videoLimit = 512_000_000;
export function canTransfer(name, size) {
  return Number.isSafeInteger(size) && size >= 0 &&
    (size <= transferLimit || (size <= videoLimit && /\.(mp4|mov|webm|m4v|mkv|ogv|ts|avi)$/i.test(name)));
}

export async function warnLarge(file, memory = false) {
  const message = memory
    ? (english ? 'Temporary storage is unavailable. Using memory may close this tab and lose unsaved work. Try a shorter clip if possible.'
      : '임시 저장소를 열 수 없습니다. 메모리로 처리하면 탭이 닫히고 저장하지 않은 작업이 사라질 수 있어요. 짧게 잘라서 시도하는 편이 안전합니다.')
    : (english ? 'This may take a long time and run out of space or memory. Save other work first and keep this tab open.'
      : '처리 시간이 길어지고 저장 공간이나 메모리가 부족해질 수 있습니다. 다른 작업을 먼저 저장하고 탭을 열어 두세요.');
  const ok = await confirmBox((english ? 'Large media · ' : '대용량 미디어 · ') + fmtBytes(file.size), message,
    memory ? (english ? 'Try in memory' : '메모리로 시도') : (english ? 'Continue' : '계속하기'));
  if (!ok) throw new DOMException('Cancelled', 'AbortError');
}
