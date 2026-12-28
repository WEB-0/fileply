# Windows에서 파일 선택 후 / 키로 열기

1. Windows 10 또는 11의 Chrome이나 Edge에서 [Fileply](https://fileply.kr/)를 앱으로 설치합니다.
2. 단축키를 원하면 홈페이지에서 `Fileply.exe`를 내려받아 실행합니다. 알림 영역에 Fileply 아이콘이 나타납니다. **로그인 시 자동 실행은 등록하지 않습니다.** 재부팅한 뒤에는 다시 실행하세요.
3. 탐색기 파일 목록이나 바탕 화면에서 PDF, 한글 문서, 이미지 등 지원 파일을 선택하고 **/** 키를 누릅니다. 파일을 처음 열 때는 브라우저에서 확인을 요청할 수 있습니다. 여러 파일은 화면에 보인 순서로 한 번에 전달합니다.

알림 영역의 아이콘을 우클릭하면 일시 정지하거나 종료할 수 있습니다. 종료 후 실행 파일을 삭제하면 단축키 도우미가 제거됩니다. 웹앱은 브라우저에서 별도로 관리할 수 있습니다.

조직의 보안 정책이나 SmartScreen에서 실행을 차단하면 파일을 우클릭하고 **연결 프로그램 → Fileply**를 사용하세요. 브라우저에서 파일 연결을 제공하지 않으면 열린 Fileply 창에 파일을 끌어 놓을 수 있습니다.

## 배포 파일 확인

[홈페이지에서 받는 Fileply.exe](https://fileply.kr/downloads/Fileply.exe)는 서명되지 않은 시험판입니다. 배포본은 Mono로 .NET Framework 4.8 대상 빌드와 자체 검사를 마쳤으며, Windows 탐색기에서의 실제 실행은 아직 확인하지 못했습니다.

파일의 SHA-256 값은 `f53694c4d3bea78164cc550262f5dd14ad6f9b6558f62ed954930a7d34b4046b`입니다. PowerShell에서 `Get-FileHash .\Fileply.exe`로 확인할 수 있습니다. 값이 다르면 실행하지 마세요.

## 동작과 제한

- .NET Framework 4.8에서 실행되는 단일 사용자용 도우미입니다. 관리자 권한, 키 입력 기록, 클립보드, 파일 업로드, 자동 실행 등록이 필요하지 않습니다. 기본 앱을 바꾸지 않습니다.
- Chrome과 Edge의 기본 설치 경로, 기본 프로필 및 번호가 매겨진 프로필을 지원합니다. 두 브라우저에 모두 설치했으면 Chrome을 먼저 찾습니다. 프로필별 웹앱 폴더와 [Chromium의 앱 실행 인수](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/web_applications/os_integration/web_app_handler_registration_utils_win.cc)를 사용합니다. 브라우저 업데이트, 사용자 지정 경로, 회사 정책 등에 따라 인식하지 못할 수 있습니다.
- 한국어 및 미국 영어 자판의 기본 슬래시 키(VK_OEM_2)를 사용합니다. 숫자 키패드의 나누기 키는 지원하지 않습니다. [RegisterHotKey](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-registerhotkey)로 파일 목록에 초점이 있고 선택 항목이 있을 때 키 한 개를 등록합니다. 다른 앱이 이미 사용 중이면 충돌을 알립니다.
- 창과 선택 상태를 80밀리초마다 확인합니다. 포커스를 옮긴 직후에는 키 등록이나 해제가 잠시 늦을 수 있습니다. 실행 직전 활성 탭과 파일 목록을 다시 확인하며, 선택한 파일 경로는 키를 눌렀을 때 [IFolderView.Items](https://learn.microsoft.com/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifolderview-items)로 가져옵니다. 폴더, 가상 항목, 미지원 확장자 또는 명령줄 한도를 넘는 목록은 전체를 거절합니다.
- 탐색기 목록의 초점이 확인되지 않는 셸이나 비표준 파일 관리자에서는 단축키를 사용할 수 없습니다. 파일 이름과 경로는 브라우저의 로컬 실행 인수에 포함되며 같은 사용자 계정의 프로세스 도구에서 보일 수 있습니다.

## Windows 빌드와 검증

.NET Framework 4.8을 사용할 수 있는 Windows 개발자 명령 프롬프트에서 이 폴더로 이동합니다. 컴파일러와 빌드 환경이 다르면 파일의 해시도 달라집니다.

```bat
csc.exe /nologo /target:winexe /platform:anycpu /optimize+ /codepage:65001 /win32icon:Fileply.ico /out:Fileply.exe /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll Browser.cs Explorer.cs Program.cs TestWindows.cs
```

PowerShell에서 아래 검사를 실행합니다. `--windows-test`는 격리된 Windows 테스트 컴퓨터에서만 실행하세요. 이 명령은 탐색기 COM 객체 확인, 단축키의 임시 등록과 해제, 알림 영역 아이콘의 생성과 해제를 확인합니다. 사용자 입력을 생성하거나 선택한 파일을 열지 않습니다. 데스크톱 셸이 없는 서비스 세션에서는 확인할 수 있는 범위가 제한적입니다.

```powershell
foreach ($check in '--self-test', '--windows-test') {
  $result = Start-Process -FilePath .\Fileply.exe -ArgumentList $check -Wait -PassThru
  if ($result.ExitCode -ne 0) { throw "$check failed ($($result.ExitCode))" }
}
```

최종 수동 확인에는 Chrome과 Edge 각각에서 한글·공백이 있는 파일 두 개 열기, 탐색기 탭을 바꾼 뒤 현재 탭의 파일만 열기, 바탕 화면, 검색·주소·이름 변경 중 입력, 다른 앱, 일시 정지, 종료 및 설치되지 않은 경우를 포함합니다.
