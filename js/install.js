import { locale } from './lang.js';
import { h, fill, icon } from './core/dom.js';

// The install event belongs to this tab and is consumed by a single user gesture.
// A missing event can mean an existing install, startup, private mode or an
// unsupported browser. Never infer a successful install from its absence.
const top = document.getElementById('desktop-install');
const foot = document.getElementById('install-app');
const mode = matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
const ua = navigator.userAgent;
const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const windows = !mobile && /Win/.test(navigator.userAgentData?.platform || navigator.platform);
const mac = !mobile && /Mac/.test(navigator.userAgentData?.platform || navigator.platform);
const platform = windows ? 'windows' : mac ? 'mac' : 'other';
const requested = new URLSearchParams(location.search).get('install');
const site = /^https?:$/.test(location.protocol);
let pending = null;
let installing = false;
let installed = mode.matches;
const strings = (ko, en, ja, cn, tw) => ({ko, en, ja, 'zh-CN':cn, 'zh-TW':tw}[locale] || en);
const installLabel = strings('앱 설치','Install app','アプリをインストール','安装应用','安裝應用程式');
const shortcutLabel = strings('탐색기 단축키','Explorer shortcut','エクスプローラーのキー','资源管理器快捷键','檔案總管快速鍵');
const guide = strings('앱 설치 안내','Install guide','インストール方法','安装指南','安裝指南');
const close = strings('닫기','Close','閉じる','关闭','關閉');
const styles = {
  windows: strings('Windows에서 사용하기','Use on Windows','Windows で使う','在 Windows 上使用','在 Windows 上使用'),
  mac: strings('Mac에서 사용하기','Use on Mac','Mac で使う','在 Mac 上使用','在 Mac 上使用'),
  other: strings('Fileply 설치','Install Fileply','Fileply をインストール','安装 Fileply','安裝 Fileply')
};
const dialog = h('dialog', {class:'install-sheet', 'aria-labelledby':'setup-title'});
const body = h('div', {class:'setup-content'});
const dismiss = h('button', {class:'icon-btn setup-close', type:'button', 'aria-label':close,
  onclick:() => dialog.close()}, icon('close'));
dialog.append(dismiss, body);
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
});
document.body.append(dialog);
let current = platform;

function display() {
  if (!site) return;
  const offer = !mobile && (!installed || windows);
  const label = installed ? shortcutLabel : installLabel;
  top.hidden = !offer;
  top.setAttribute('aria-label', label);
  top.title = label;
  top.disabled = installing;
  fill(top, icon(installed ? 'key' : 'download'), h('span',null,label));
  foot.hidden = mobile && !pending;
  foot.textContent = mobile ? installLabel : installed ? styles[platform] : guide;
  if (dialog.open) render();
}

function instructions(os) {
  if (os === 'mac') return strings(
    'Finder에서 파일을 우클릭하고 ‘다음으로 열기 → Fileply’를 선택하세요.',
    'In Finder, right-click your files and choose Open With → Fileply.',
    'Finder でファイルを右クリックし、「このアプリケーションで開く → Fileply」を選びます。',
    '在访达中右键点按文件，选择“打开方式 → Fileply”。',
    '在 Finder 中按右鍵點選檔案，選擇「打開檔案的應用程式 → Fileply」。');
  if (os === 'windows') return strings(
    '탐색기에서 파일을 우클릭하고 ‘연결 프로그램 → Fileply’를 선택하세요.',
    'Right-click your files in Explorer and choose Open with → Fileply.',
    'エクスプローラーでファイルを右クリックし、「プログラムから開く → Fileply」を選びます。',
    '在文件资源管理器中右键单击文件，选择“打开方式 → Fileply”。',
    '在檔案總管中按右鍵點選檔案，選擇「開啟檔案 → Fileply」。');
  return strings('설치 없이도 여기에 파일을 끌어 놓으면 바로 작업할 수 있어요.',
    'You can also drop files here without installing.','インストールせずにファイルをドロップして使えます。',
    '也可以直接拖入文件，无需安装。','也可以直接拖入檔案，無需安裝。');
}

function setupHint() {
  if (mobile && current === 'other') return strings(
    '브라우저 메뉴에서 ‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택하세요.',
    'Choose Install app or Add to Home Screen in your browser menu.',
    'ブラウザのメニューで「アプリをインストール」または「ホーム画面に追加」を選びます。',
    '从浏览器菜单中选择“安装应用”或“添加到主屏幕”。',
    '從瀏覽器選單中選取「安裝應用程式」或「加入主畫面」。');
  const browsers = current === 'mac' ? 'Chrome' : 'Chrome / Edge';
  return strings(
    browsers+'에서 fileply.kr을 열고 주소창의 설치 아이콘을 누르세요. 이미 설치했다면 다시 설치할 필요 없어요.',
    'Open fileply.kr in '+browsers+' and select Install in the address bar. Skip this if already installed.',
    browsers+' で fileply.kr を開き、アドレスバーのインストールを選びます。インストール済みなら不要です。',
    '用 '+browsers+' 打开 fileply.kr，点击地址栏的安装图标。已安装可跳过。',
    '用 '+browsers+' 開啟 fileply.kr，按一下網址列的安裝圖示。已安裝可略過。');
}

function windowsHelper() {
  const download = h('a', {class:'btn setup-download',href:'./downloads/Fileply.exe',download:'Fileply.exe'},
    icon('download'), strings('Fileply.exe 받기','Download Fileply.exe','Fileply.exe をダウンロード','下载 Fileply.exe','下載 Fileply.exe'));
  return h('section',{class:'setup-helper'},
    h('h3',null, h('kbd',null,'/'),strings('한 키로 열기','Open with one key','キーひとつで開く','一键打开','一鍵開啟'),
      h('small',null,strings('선택 사항','Optional','任意','可选','選用'))),
    h('p',null,strings(
      '앱 설치 후 Fileply.exe를 실행하세요. 탐색기나 바탕 화면에서 파일을 선택하고 / 키를 누르세요.',
      'After installing the app, run Fileply.exe. While it’s running, select files in Explorer or on the desktop and press /.',
      'アプリをインストールして Fileply.exe を起動します。実行中はエクスプローラーやデスクトップでファイルを選択し、/ を押します。',
      '安装应用后运行 Fileply.exe。运行期间，在资源管理器或桌面上选中文件并按 /。',
      '安裝應用程式後執行 Fileply.exe。執行期間，在檔案總管或桌面選取檔案並按 /。')),
    download, h('small',{class:'setup-note'},strings(
      'Windows 10·11용 시험판으로, 서명이 없어 보안 경고가 뜰 수 있습니다. 단축키는 실행 중에만 작동하며 알림 영역에서 종료할 수 있습니다.',
      'Unsigned preview for Windows 10 and 11. Windows may warn you. The shortcut only works while the helper is running. Quit from the tray icon.',
      'Windows 10・11 用の未署名の試用版です。通知領域の Fileply から終了できます。',
      '适用于 Windows 10 和 11 的未签名预览版。可通过托盘图标退出。',
      '適用於 Windows 10 和 11 的未簽署預覽版。可從系統匣圖示結束。'), ' ',
      h('a',{href:'https://github.com/WEB-0/fileply/tree/main/desktop/windows#배포-파일-확인',target:'_blank',rel:'noopener noreferrer'},
        strings('파일 검증 정보','Verify download','ファイルの確認','验证下载','驗證下載'))));
}

function render() {
  const here = current === platform;
  const ready = here && installed;
  const canPrompt = here && !installed && !!pending;
  const title = ready ? strings('Fileply 설치 완료','Fileply is installed','インストール完了','已安装 Fileply','已安裝 Fileply') : styles[current];
  fill(body,
    h('div',{class:'setup-heading'},h('img',{src:'./assets/icon-192.png',width:46,height:46,alt:''}),
      h('h2',{id:'setup-title'},title)),
    !ready && !canPrompt ? h('p',{class:'setup-help'},setupHint()) : null,
    h('p',{class:'setup-how'},instructions(current)),
    canPrompt ? h('button',{type:'button',class:'btn btn-primary setup-cta',onclick:promptInstall},icon('download'),installLabel) : null,
    current === 'windows' ? windowsHelper() : null,
    h('div',{class:'setup-bottom'},...['mac','windows'].filter(other=>other!==current).map(other=>
      h('button',{type:'button',class:'text-button',onclick:()=>{current=other; render(); dismiss.focus();}},styles[other])),
      h('button',{type:'button',class:'btn',onclick:()=>dialog.close()},close)));
}

function show(os = platform) {
  current = os;
  render();
  if (!dialog.open) dialog.showModal();
}
async function promptInstall() {
  if (installing) return;
  if (!pending || installed) return show();
  const offer = pending;
  pending = null;
  installing = true;
  try {
    // Prompt from the original click, without a timeout or another permission.
    const choice = await offer.prompt() || await offer.userChoice;
    if (choice?.outcome === 'accepted') {
      installed = true;
      if (!mobile && !document.querySelector('dialog:modal:not(.install-sheet)')) show();
    }
  } catch { if (!mobile) show(); }
  finally { installing = false; display(); }
}
top.onclick = promptInstall;
foot.onclick = () => mobile ? promptInstall() : show();
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  if (installed) return;
  pending = event;
  display();
});
// The browser may open the installed app in a tab for a file launch.
export function markInstalled() {
  installed = true;
  pending = null;
  display();
}
window.addEventListener('appinstalled', markInstalled);
mode.addEventListener('change', () => { if (mode.matches) markInstalled(); });
display();
if (site && ['1','mac','windows'].includes(requested)) {
  const target = requested === '1' ? platform : requested;
  // Open after the app has mounted its navigation and restored the session.
  const openGuide = () => { if (!document.querySelector('dialog:modal')) show(target); };
  if (document.readyState === 'complete') queueMicrotask(openGuide);
  else window.addEventListener('load', openGuide, {once:true});
}
