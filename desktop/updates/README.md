# PC 앱 자동 업데이트와 배포

Windows와 Mac용 Fileply는 앱 실행 시와 이후 약 30분마다 업데이트를 확인합니다. 앱 메뉴의 **작업 화면 업데이트 확인**으로도 확인할 수 있습니다. 이미 열린 창은 원래 화면을 유지합니다. 다음 창이 열릴 때 검증을 마친 새 화면을 사용합니다. 인터넷이 없거나 검사에 실패하면 마지막으로 검증한 화면 또는 설치 파일에 포함된 화면으로 계속 작업할 수 있습니다.

## 홈페이지와 작업 화면 배포

GitHub에서 파일을 직접 편집하고 `main`에 커밋하거나 검토한 변경을 병합하세요. [Fileply Pages 실행 내역](https://github.com/WEB-0/fileply/actions/workflows/fileply-pages.yml)에서 해당 커밋의 **deploy**가 성공하면 [홈페이지](https://fileply.kr/)와 Windows·Mac용 작업 화면이 함께 공개됩니다. 로컬에서 `npm run deploy`를 써도 같은 절차가 실행됩니다. 서명용 Mac을 켜 둘 필요가 없습니다.

1. 웹 테스트와 설치 파일의 체크섬을 확인하고, [패키지 생성기](../../scripts/desktop-update.py)로 작업 화면을 만듭니다. 신규 파일은 앱이 지원하는 경로와 형식으로 추가하세요. 런타임 폴더에 지원하지 않는 파일이 있으면 배포를 중단합니다.
2. [워크플로](../../.github/workflows/fileply-pages.yml)의 서명 작업은 저장소와 최신 `main` 커밋을 확인합니다. 이 작업에서는 저장소를 체크아웃하거나 프로젝트 코드를 실행하지 않습니다. `fileply-signing` 환경은 `main` 브랜치만 허용하며 `FILEPLY_UPDATE_KEY`를 서명 단계에만 전달합니다.
3. Windows와 Mac에서 실제 배포 EXE와 DMG로 새 서명본을 검사합니다. [배포 준비 단계](../../scripts/stage-pages.sh)에서 해당 커밋으로 묶음을 다시 만들어 바이트 단위로 대조하고 서명을 검증합니다. 홈페이지와 검증된 묶음은 하나의 GitHub Pages 배포에 포함됩니다. 생성물인 `desktop-updates/`는 저장소에 커밋하지 않습니다.

## 실패와 복구

검사가 실패하면 이전 공개본을 유지합니다. 원인을 고쳐 `main`에 반영하거나 일시적인 장애라면 최신 `main`으로 **Run workflow**를 새로 실행하세요. 기능을 되돌릴 때도 변경을 취소하는 새 커밋을 만들어 배포하세요. 앱은 이미 받은 버전보다 낮은 번호를 거부합니다.

서명키의 원본은 공개 저장소 밖에 보관합니다. `main`에 쓰기 권한이 있는 사용자는 배포 워크플로를 수정할 수 있으므로 쓰기 권한을 제한하고 변경 사항을 검토하세요. [단축키 설정](../../assets/desktop-settings.json)은 서명한 작업 화면에 포함됩니다. 기본값 `slash`는 /, `shift-slash`는 Shift와 /를 함께 누르는 방식입니다. 이 두 값만 지원합니다. 임의의 명령이나 단축키를 전달할 수 없습니다. 사용자가 단축키를 끄면 그 선택을 유지합니다.

## 앱 본체 배포

운영체제 연동, 권한 안내, 앱에 고정된 공개키, 지원 형식 등을 바꾸면 변경된 앱을 다시 빌드합니다. 앱이 실행될 때와 약 6시간마다 새 서명본을 확인합니다. 다운로드를 마친 뒤 사용자가 메뉴에서 종료하면 검증 후 교체합니다. 작업창을 강제로 닫거나 운영체제 권한을 대신 승인하지 않습니다. 설치 위치와 자동 업데이트 해제 방법은 [Mac](../finder/README.md)과 [Windows](../windows/README.md) 사용법에 있습니다.

1. 배포할 운영체제만 빌드 번호를 올립니다. Mac은 `CFBundleVersion`, Windows는 `AppRelease.Build`입니다. 앱 표시 버전과 `js/install.js`의 다운로드 캐시 번호, 관련 테스트를 갱신하고 새 설치 파일과 SHA-256 파일을 `downloads/`에 둡니다.
2. 검토한 릴리스만 배포용 Mac에서 아래 명령으로 서명합니다. `BUILD`에는 새 빌드 번호를 지정하세요. 아래 예시는 Windows만 서명하고 Mac은 기존 서명을 검증합니다. Mac만 바꿀 때는 `--platform mac`을 쓰고 두 앱을 같은 새 빌드 번호로 배포할 때만 `--platform` 옵션을 생략하세요. 개인키는 소유자만 읽도록 보관하고 저장소, GitHub Actions, 배포물에 넣지 마세요. 작업 화면 서명과 별도 키를 사용합니다.

```sh
python3 scripts/app-release.py --platform windows --build "$BUILD" --sign "$HOME/Library/Application Support/Fileply Release/native-v1.pem"
python3 scripts/app-release.py
```

3. 변경한 설치 파일과 체크섬, 해당 운영체제의 `app-updates/v1/windows.txt` 또는 `app-updates/v1/mac.txt`를 함께 커밋합니다. 검증 브랜치에서 워크플로를 실행해 실제 배포 파일의 오류 복구와 변조 거부를 확인한 뒤 main에 반영하세요. 이미 공개한 빌드 번호로 다른 파일을 서명하지 마세요.

앱 본체는 `https://fileply.kr/app-updates/v1/`에서 해당 운영체제의 서명 정보를, `https://fileply.kr/downloads/`에서 정해진 설치 파일을 받습니다. `Fileply-App-v1` 형식은 플랫폼, 빌드 번호, 바이트 수와 SHA-256을 서명에 포함합니다. 플랫폼이 다르거나 서명 또는 해시가 일치하지 않는 파일은 거부합니다. 새 앱을 준비해 교체할 때 오류가 발생하면 기존 앱을 유지하거나 복구합니다. Fileply 자체 서명은 Apple 공증이나 Windows 게시자 코드 서명을 제공하지 않습니다.

## 작업 화면 검증 방식

앱이 요청하는 주소는 `https://fileply.kr/desktop-updates/v1/manifest.txt`와 같은 경로의 `site.bin?v=<버전>`입니다. 로그인 정보, 쿠키, 선택한 파일의 경로·이름·내용은 업데이트 요청에 포함하지 않습니다. 서버에 IP 주소가 전달됩니다. 다른 주소로 리디렉션되지 않습니다.

`manifest.txt`에는 형식명 `Fileply-Web-v1`, 버전 번호(GitHub Actions 실행 ID), 콘텐츠 바이트 수, 소문자 SHA-256, Base64 서명이 LF로 구분되어 있습니다. 마지막 줄도 LF로 끝납니다. 앞 네 줄을 마지막 LF까지 포함하여 RSA-3072 PKCS#1 v1.5와 SHA-256으로 서명합니다. 저장소에는 같은 공개키의 PEM, DER, XML 표현만 둡니다. 비공개키를 소스, 빌드 결과, 로그에 포함하지 마세요. 서명 전 배포 스크립트와 작업 화면의 변경 사항을 검토하세요.

앱은 서명 및 이전 적용 버전, 크기, 해시, 경로와 확장자를 확인합니다. 32 MiB, 2,048개 리소스, 파일 하나당 16 MiB를 넘을 수 없습니다. 서명은 웹 묶음에 대한 검증입니다. Windows 실행 파일의 코드 서명, Apple 공증 또는 선택 기능이 받는 외부 라이브러리까지 인증하지 않습니다.
