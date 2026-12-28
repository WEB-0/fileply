# Windows용 Fileply 2.1

[Fileply.exe](https://fileply.kr/downloads/Fileply.exe) 하나를 내려받아 실행하세요. Chrome이나 Edge에서 웹앱을 추가로 설치할 필요가 없습니다. 예전 Fileply 단축키 도우미가 실행 중이면 알림 영역의 도우미 메뉴에서 **종료**를 먼저 누르세요.

1. 파일 탐색기 또는 바탕 화면에서 지원 파일을 한 개 이상 선택합니다.
2. **/** 키를 누르세요. 선택한 파일이 탐색기에 보이던 순서로 새 작업창에 나타납니다.
3. 작업이 끝나면 결과를 저장하세요. 창을 닫아도 단축키는 유지됩니다. 작업 표시줄의 알림 영역에서 Fileply 아이콘을 두 번 클릭하면 빈 작업창을 엽니다.

파일을 실행 파일이나 열려 있는 작업창에 끌어 놓아도 됩니다. **/** 키는 한국어·미국 영어 자판의 기본 슬래시 키입니다. 숫자 키패드의 나누기 키는 지원하지 않습니다. 앱 안에서 **/** 키는 도구 검색에 사용합니다.

## 작업 화면 업데이트

- 2.0을 사용했다면 알림 영역에서 Fileply를 종료하고 새 EXE로 한 번 교체하세요. 로그인이나 우클릭 메뉴를 등록했다면 같은 경로에 보관하세요.
- 앱을 열고 실행 중 30분마다 작업 화면의 새 버전을 확인합니다. 알림 영역의 Fileply 아이콘을 우클릭하고 **작업 화면 업데이트 확인**을 선택해 바로 확인할 수도 있습니다. 같은 메뉴에 버전과 상태가 표시됩니다.
- 확인을 마친 버전은 **새 작업창**부터 적용됩니다. 이미 열어 둔 창은 파일과 작업을 유지합니다. 인터넷 연결이나 검증에 문제가 생기면 기존 화면을 계속 사용합니다. 단축키, 파일 연결, WebView2 등 Windows 쪽 코드 변경은 새 EXE를 받아야 합니다.

## 선택 설정과 종료

알림 영역의 Fileply 아이콘을 우클릭하세요. 로그인 실행과 우클릭 메뉴는 처음에는 꺼져 있습니다. 각 항목을 다시 누르면 해제됩니다.

- **로그인 시 시작**을 켜면 다음 로그인부터 작업창을 띄우지 않고 대기합니다.
- **탐색기 우클릭 메뉴에 추가**를 켜면 지원하는 파일 한 개를 우클릭해 **Fileply로 열기**를 선택할 수 있습니다. Windows 11에서는 **더 많은 옵션 표시**에 있을 수 있습니다. 기본 앱은 그대로 유지됩니다.
- **단축키 일시 정지**는 창을 유지하면서 단축키 사용을 멈춥니다. **종료**는 현재 실행 중인 Fileply의 창과 단축키를 종료합니다.

실행 파일의 위치를 옮기거나 삭제할 때는 켜 둔 두 설정을 먼저 끄고 종료하세요. 다른 위치에서 다시 실행한 뒤 필요한 설정을 켜면 됩니다.

## 배포 파일 확인

Windows 10·11에서 .NET Framework 4.8과 Microsoft Edge WebView2 런타임 131.0.2903.40 이상을 사용합니다. 런타임이 없거나 오래되었다면 [Microsoft 공식 다운로드 페이지](https://developer.microsoft.com/microsoft-edge/webview2/#download)에서 설치하거나 업데이트한 뒤 Fileply.exe를 다시 실행하세요. [WebView2 배포 방식](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution)을 참고하세요.

배포본은 코드 서명되지 않은 시험판입니다. Windows 탐색기와의 실제 연동은 아직 확인하지 못했습니다. PowerShell에서 `Get-FileHash .\Fileply.exe`로 확인한 SHA-256 값을 [배포 파일의 검증 값](../../downloads/Fileply.exe.sha256)과 비교하세요. 다르거나 Windows 보안 정책에서 실행을 차단한다면 [웹 작업 공간](https://fileply.kr/)을 이용하세요.

## 파일 처리와 권한

- 기본 작업 화면과 단축키 기능은 EXE에 포함됩니다. 앱은 실행할 때 포함된 웹 파일을 사용자 계정의 `%LOCALAPPDATA%\Fileply\Sessions`에 풉니다. 정적 파일은 WebView2의 가상 호스트에만 연결하며 별도의 통신 서버를 열지 않습니다. 런타임 로더는 `Loader`, 앱의 메모와 설정 등 웹 데이터는 `WebView2` 하위 폴더에 남을 수 있습니다. 사이트와 저장 공간이 분리되어 있습니다. 필요한 메모와 첨부를 먼저 내보내세요.
- 업데이트 확인은 fileply.kr의 고정된 HTTPS 주소에만 접속합니다. 선택한 파일이나 파일명, 경로, 로그인 정보, 쿠키를 전송하지 않습니다. 일반 웹 요청처럼 서버에 접속 IP 주소가 전달됩니다.
- 앱에 들어 있는 공개키로 업데이트 서명을 확인하고 파일 크기, SHA-256 값, 허용 경로와 버전을 검사합니다. 검증된 웹 파일과 서명 정보는 `%LOCALAPPDATA%\Fileply\WebUpdates\v1`에 보관하며 앱을 다시 열 때도 검증합니다. 검증에 실패하면 EXE에 포함된 화면으로 시작합니다. 업데이트에서 EXE나 DLL을 내려받거나 실행하지 않습니다.
- 탐색기에서 파일 목록에 초점이 있고 항목이 선택된 동안 [RegisterHotKey](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-registerhotkey)로 **/** 키 하나를 등록합니다. 키 입력 내역이나 클립보드를 수집하지 않습니다. 창과 선택 상태를 약 80밀리초마다 확인하므로 초점 변경 직후 등록·해제가 조금 늦을 수 있습니다.
- 키를 누르면 [선택 항목](https://learn.microsoft.com/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifolderview-items)과 활성 탭을 다시 확인합니다. 폴더, 가상 항목, 지원하지 않는 형식이나 4,096개를 초과하는 목록은 열지 않습니다. 실행 파일에 직접 끌어 놓거나 우클릭 메뉴를 쓸 때 Windows가 파일 경로를 실행 인수로 전달합니다.
- 앱이 명시적으로 전달받은 파일만 내장 작업창에 읽기 전용 파일 핸들로 제공합니다. 웹 콘텐츠가 앱에 임의의 파일 경로를 요청하는 기능은 없습니다. 변환과 편집은 사용자의 기기에서 실행합니다. 추가 프로그램이나 글꼴은 인터넷에서 받을 수 있습니다. 공유, 기기 간 전송, 속도 측정과 저장 정보는 [개인정보 안내](https://fileply.kr/about/ko.html#privacy)를 확인하세요.
- WebView2 SDK의 라이선스와 고지는 알림 영역의 **라이선스** 메뉴에서 볼 수 있습니다. [라이선스](webview2/LICENSE.txt)와 [고지](webview2/NOTICE.txt)도 함께 제공합니다.

## 빌드와 시험

Visual Studio 2022 개발자 PowerShell에서 .NET Framework 4.8 대상 도구와 Python 3.9 이상을 준비하세요. 이 폴더에서 아래 명령을 실행합니다.

```powershell
.\build.ps1
```

빌드 스크립트는 NuGet의 Microsoft.Web.WebView2 1.0.2903.40 패키지를 SHA-256으로 확인하고 웹 파일, 라이선스, 관리 어셈블리 및 x86·x64·ARM64 네이티브 로더를 단일 파일에 포함합니다. 결과는 `desktop/build/windows/Fileply.exe`에 생성됩니다. 컴파일러와 빌드 환경에 따라 파일의 해시가 달라집니다.

`--verify-update <폴더> [이미 적용한 버전 번호]`는 테스트 폴더의 `manifest.txt`와 `site.bin`을 읽어 앱과 같은 기준으로 검증합니다. 버전 번호를 지정하면 그보다 큰 업데이트만 통과합니다. 이 검사는 네트워크에 접속하거나 실제 앱 캐시를 바꾸지 않습니다.

`--self-test`는 포함된 리소스, 서명과 허용 파일 검사, 단축키 활성화 조건, 허용 경로와 출처를 확인합니다. `--windows-test`는 격리된 Windows 데스크톱에서만 실행하세요. 이 검사는 탐색기 COM 객체, 단축키 등록·해제, 알림 아이콘과 실제 WebView2 작업창에서 한글 이름의 예시 파일 두 개가 순서대로 열리는지 확인합니다. 사용자 파일을 열거나 자동 실행 설정을 바꾸지 않습니다.

```powershell
foreach ($check in '--self-test', '--windows-test') {
  $result = Start-Process -FilePath ..\build\windows\Fileply.exe -ArgumentList $check -Wait -PassThru
  if ($result.ExitCode -ne 0) { throw "$check failed ($($result.ExitCode))" }
}
```

최종 수동 확인에는 탐색기·바탕 화면에서 여러 파일 열기, 활성 탭 전환, 검색·주소창·이름 변경 중 입력, 작업창에서 저장, 로그인·우클릭 설정과 해제, 단축키 일시 정지 및 종료가 포함됩니다.
