import { download, fmtBytes } from '../core/files.js';
import { locale } from '../lang.js';

const requested = {
  ko: '다운로드를 요청했어요.',
  en: 'Download requested.',
  ja: 'ダウンロードをリクエストしました。',
  'zh-CN': '已请求下载。',
  'zh-TW': '已要求下載。',
};

// The browser or WebView can cancel a download after the link is clicked.
export function requestDownload(blob, name, status) {
  download(blob, name);
  status.textContent = (requested[locale] ?? requested.en) + ' · ' + fmtBytes(blob.size);
}
