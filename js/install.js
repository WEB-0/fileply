import { locale } from './lang.js';
import { h, fill, icon } from './core/dom.js';

// The web app and the native apps are independent. Only offer a download
// from the site. Browser installation remains available as a separate option.
const native = window.fileplyDesktop === true;
const site = !native && /^https?:$/.test(location.protocol);
const top = document.getElementById('desktop-install');
const foot = document.getElementById('install-app');
const mode = matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const platform = mobile ? '' : (navigator.userAgentData?.platform || navigator.platform);
const system = /^win/i.test(platform) ? 'windows' : /^mac/i.test(platform) ? 'mac' : 'other';
const requested = new URLSearchParams(location.search).get('install');
const t = (ko, en, ja, cn, tw) => ({ko, en, ja, 'zh-CN':cn, 'zh-TW':tw}[locale] || en);
const downloadLabel = t('앱 다운로드','Download app','アプリをダウンロード','下载应用','下載應用程式');
const installLabel = t('앱 설치','Install app','アプリをインストール','安装应用','安裝應用程式');
const guide = t('앱 설치 안내','Install guide','インストール方法','安装指南','安裝指南');
const close = t('닫기','Close','閉じる','关闭','關閉');
const titles = {
  windows:t('Windows용 Fileply','Fileply for Windows','Windows 版 Fileply','Windows 版 Fileply','Windows 版 Fileply'),
  mac:t('Mac용 Fileply','Fileply for Mac','Mac 版 Fileply','Mac 版 Fileply','Mac 版 Fileply'),
  other:guide
};
const dialog = h('dialog',{class:'install-sheet','aria-labelledby':'setup-title'});
const body = h('div',{class:'setup-content'});
const dismiss = h('button',{class:'icon-btn setup-close',type:'button','aria-label':close,
  onclick:()=>dialog.close()},icon('close'));
let pending = null;
let installing = false;
let installed = mode.matches;
let current = system;
function external(url, label) {
  return h('a',{href:url,target:'_blank',rel:'noopener noreferrer'},label);
}

function desktop(os) {
  const mac = os === 'mac';
  const file = mac ? 'Fileply.dmg' : 'Fileply.exe';
  const button = h('a',{class:'btn btn-primary setup-download',href:'./downloads/'+file+'?v=2',download:file},
    icon('download'),t(file+' 받기','Download '+file,file+' を入手','下载 '+file,'下載 '+file));
  const steps = mac ? [
    t('DMG를 열고 Fileply를 응용 프로그램 폴더로 끌어놓은 뒤 실행하세요.',
      'Open the DMG, drag Fileply to Applications, then launch it from there.',
      'DMG を開き、Fileply をアプリケーションにドラッグして起動します。',
      '打开 DMG，将 Fileply 拖到“应用程序”并启动。','打開 DMG，將 Fileply 拖到「應用程式」並啟動。'),
    t('‘손쉬운 사용 열기’를 누르고 Fileply를 켜세요. Finder 제어 요청이 뜨면 용도를 확인하고 허용하세요.',
      'Open Accessibility settings from the app and enable Fileply. If prompted, review and allow Finder control.',
      'アプリからアクセシビリティ設定を開き Fileply をオンにします。必要に応じて Finder の制御を許可します。',
      '在应用中打开辅助功能并启用 Fileply。按提示确认是否允许控制访达。','在應用程式中打開輔助使用並啟用 Fileply。依提示確認是否允許控制 Finder。')
  ] : [
    t('받은 EXE를 실행하세요. 웹앱을 따로 설치할 필요가 없습니다.',
      'Run the downloaded EXE. No separate Fileply web app is needed.',
      'ダウンロードした EXE を起動します。Web アプリの追加は不要です。',
      '运行下载的 EXE，无需另外安装网页应用。','執行下載的 EXE，無需另外安裝網頁應用程式。')
  ];
  const pick = mac ? t('Finder에서 파일 선택','Select files in Finder','Finder でファイルを選択','在访达中选择文件','在 Finder 中選取檔案')
    : t('탐색기에서 파일 선택','Select files in Explorer','エクスプローラーでファイルを選択','在资源管理器中选择文件','在檔案總管中選取檔案');
  const hint = t('앱을 실행해 둔 상태에서 사용하세요.','Keep Fileply running to use the shortcut.',
    'Fileply の起動中に使えます。','快捷键仅在应用运行时可用。','快速鍵僅在應用程式執行時可用。');
  const help = mac ? macHelp() : windowsHelp();
  const caution = mac ? t('Apple 공증을 받지 않은 시험판입니다.','This preview is not notarized by Apple.',
      'Apple 未公証の試用版です。','此预览版未经 Apple 公证。','此預覽版未經 Apple 公證。')
    : t('Windows 서명이 없는 시험판입니다.','This Windows preview is unsigned.',
      'Windows 用の未署名の試用版です。','此 Windows 预览版未签名。','此 Windows 預覽版未簽署。');
  const fallback = t('실행이 차단되면 웹에서 작업하세요.','If blocked, use the web app.',
    '起動できない場合は Web 版をご利用ください。','若无法运行，请使用网页版。','若無法執行，請使用網頁版。');
  return [
    h('div',{class:'setup-shortcut'},h('div',null,h('strong',null,pick),
      h('span',{'aria-hidden':'true'},'→'),h('kbd',null,'/')),h('p',null,hint)),
    button,
    h('ol',{class:'setup-steps'},...steps.map(text=>h('li',null,text))),
    help,
    h('small',{class:'setup-note'},caution,' ',fallback,' ',
      external('./downloads/'+file+'.sha256?v=2','SHA-256'))
  ];
}

function macHelp() {
  return h('details',{class:'setup-help'},
    h('summary',null,t('권한 설정이 어려우신가요?','How to enable the shortcut','アクセス権の設定方法','如何开启权限','如何開啟權限')),
    h('p',null,t(
      '시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용에서 Fileply를 켜세요. ‘기기 제어 및 데이터 접근’으로 표시될 수도 있습니다. 목록에 없으면 +를 눌러 응용 프로그램의 Fileply를 추가하세요.',
      'Go to System Settings → Privacy & Security → Accessibility and enable Fileply. If missing, click + and add Fileply from Applications.',
      'システム設定 → プライバシーとセキュリティ → アクセシビリティで Fileply を有効にします。一覧にない場合は + で追加します。',
      '在系统设置 → 隐私与安全性 → 辅助功能中开启 Fileply。若未列出，请点 + 从“应用程序”添加。',
      '在系統設定 → 隱私權與安全性 → 輔助使用中開啟 Fileply。若未列出，請按 + 從「應用程式」加入。')),
    h('p',null,t(
      'Finder 제어를 거절했다면 같은 화면의 자동화 → Fileply에서 Finder를 켜세요. 권한은 / 단축키에 사용됩니다. 직접 파일을 열 때는 필요 없습니다.',
      'If you denied Finder access, enable Finder under Automation → Fileply. These permissions are for the shortcut. You can open files manually without them.',
      'Finder を拒否した場合は「オートメーション」→ Fileply で Finder をオンにします。手動で開く場合は不要です。',
      '如已拒绝，请在自动化 → Fileply 中启用访达。手动打开文件无需这些权限。',
      '如已拒絕，請在自動化 → Fileply 中啟用 Finder。手動開啟檔案無需這些權限。')),
    external('https://support.apple.com/'+(locale==='ko'?'ko-kr':'en-us')+'/guide/mac-help/mh43185/mac',
      t('Apple의 권한 안내 ↗','Apple permission guide ↗','Apple の説明 ↗','Apple 支持 ↗','Apple 支援 ↗')));
}
function windowsHelp() {
  return h('details',{class:'setup-help'},
    h('summary',null,t('기존 사용자 및 실행 환경 안내','Upgrading and requirements','更新と動作環境','升级与运行环境','升級與執行環境')),
    h('p',null,t(
      '이전 단축키 도우미가 실행 중이라면 알림 영역에서 먼저 종료하세요. 새 앱도 알림 영역에서 일시 정지하거나 종료할 수 있습니다.',
      'Quit any older Fileply shortcut helper first. Use the tray icon to pause or quit the new app.',
      '以前のヘルパーを終了してから起動します。通知領域から一時停止・終了できます。',
      '先退出旧版快捷键助手。可通过托盘图标暂停或退出新应用。','請先結束舊版快速鍵助手。可透過系統匣圖示暫停或結束新應用程式。')),
    h('p',null,t(
      'Microsoft WebView2가 없는 PC에서는 실행 시 설치 안내가 표시됩니다. 실제 Windows에서 단축키와 작업창 연동은 아직 검증 중입니다.',
      'If Microsoft WebView2 is missing, Fileply offers setup instructions. Native shortcut handling on Windows still needs verification.',
      'Microsoft WebView2 がない場合は案内が表示されます。Windows 実機でのキー操作は検証中です。',
      '若缺少 Microsoft WebView2，将提示安装。Windows 实机快捷键功能尚待验证。',
      '若缺少 Microsoft WebView2，將提示安裝。Windows 實機快速鍵功能尚待驗證。')),
    external('./desktop/windows/webview2/LICENSE.txt','WebView2 License'),' · ',
    external('./desktop/windows/webview2/NOTICE.txt','Notices'));
}
function browserOption() {
  if (installed) return null;
  if (pending) return h('button',{type:'button',class:'text-button setup-cta',onclick:promptInstall},
    current === 'other' ? installLabel : t('웹앱만 설치 (/ 미지원)','Web app only (no / key)','Web 版のみ（/ 非対応）','仅安装网页应用（无 / 键）','僅安裝網頁應用程式（無 / 鍵）'));
  if (current !== 'other') return null;
  return h('p',null,t('브라우저 메뉴에서 앱 설치 또는 홈 화면에 추가를 선택하세요.',
    'Choose Install app or Add to Home Screen in your browser menu.',
    'ブラウザのメニューからインストールしてください。','请使用浏览器菜单安装。','請使用瀏覽器選單安裝。'));
}
function render() {
  const os = current;
  const arch = os === 'mac' ? 'macOS 15+ · Apple Silicon / Intel' : 'Windows 10 / 11 · WebView2';
  fill(body,
    h('div',{class:'setup-heading'},h('img',{src:'./assets/icon-192.png',width:46,height:46,alt:''}),
      h('div',null,h('h2',{id:'setup-title'},titles[os]),os==='other'?null:h('small',null,arch))),
    ...(os==='other' ? [] : desktop(os)),
    h('div',{class:'setup-bottom'},...['mac','windows'].filter(other=>other!==os).map(other=>
      h('button',{type:'button',class:'text-button setup-platform',onclick:()=>{current=other; render(); dialog.scrollTop=0; dismiss.focus();}},titles[other])),
      h('div',{class:'setup-browser'},browserOption())));
}
function show(os=system) {
  current=os;
  render();
  if (!dialog.open) dialog.showModal();
}
function display() {
  if (!site) return;
  const label = system === 'other' && !installed ? installLabel : downloadLabel;
  top.hidden = mobile || (installed && system === 'other');
  top.setAttribute('aria-label',label);
  top.title=label;
  fill(top,icon('download'),h('span',null,label));
  foot.hidden = mobile && !pending;
  foot.textContent = mobile ? installLabel : guide;
  // A deferred browser event must not collapse the permission instructions.
  if (dialog.open) fill(body.querySelector('.setup-browser'), browserOption());
}
async function promptInstall() {
  if (installing || installed || !pending) return;
  const event=pending;
  pending=null;
  installing=true;
  try {
    const result=await event.prompt() || await event.userChoice;
    if (result?.outcome==='accepted') {
      markInstalled();
      if (dialog.open) dialog.close();
    }
  } catch { if (!dialog.open) show('other'); }
  finally { installing=false; display(); }
}
export function markInstalled() {
  installed=true;
  pending=null;
  display();
}
if (site) {
  dialog.append(dismiss,body);
  document.body.append(dialog);
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog) return;
    const box=dialog.getBoundingClientRect();
    if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom) dialog.close();
  });
  top.onclick=()=>show();
  foot.onclick=()=>mobile ? promptInstall() : show();
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    if (installed) return;
    pending=event;
    display();
  });
  window.addEventListener('appinstalled',markInstalled);
  mode.addEventListener('change',()=>{ if(mode.matches) markInstalled(); });
  display();
  if (['1','mac','windows'].includes(requested)) {
    const target=requested==='1' ? system : requested;
    const openGuide=()=>{ if (!document.querySelector('dialog:modal')) show(target); };
    if (document.readyState==='complete') queueMicrotask(openGuide);
    else window.addEventListener('load',openGuide,{once:true});
  }
}
