# Fileply for Mac · Preview

macOS 15 이상의 Apple Silicon·Intel Mac에서 사용할 수 있습니다. 상단의 **Mac에서 변환**은 웹 연결 없이 실행됩니다. PDF는 파일 이름순으로 합칩니다. 사진 한 장은 PNG 또는 JPEG로, 동영상은 지원되는 경우 중간 품질 MP4로 바꿉니다. 변환에 성공한 뒤 새 이름으로 저장합니다.

중앙의 작업 공간은 WKWebView로 [웹 앱](https://web-0.github.io/fileply/)을 엽니다. 첫 실행에는 인터넷 연결이 필요합니다. 웹 앱과 Mac 변환기의 파일 선택은 서로 독립적입니다.

**Mac에서 변환 → 폴더 자동 변환**에서 JPEG·PNG·MP4를 고른 뒤 입력·저장 폴더를 따로 선택합니다. 바로 아래의 기존 파일과 새 파일, 수정 파일을 5초 간격으로 두 번 확인한 뒤 변환합니다. 하위 폴더와 심볼릭 링크는 건너뜁니다. 앱을 열어 두면 웹 도구를 바꿔도 계속 실행됩니다. 상단의 중지를 누르거나 앱을 종료하면 끝납니다. 실패한 파일은 수정하거나 다시 시작할 때 재시도합니다.

## Build a universal app

Use Xcode Command Line Tools with the macOS 15 SDK or later. From the repository root run

```sh
bash desktop/macos/check.sh
bash desktop/macos/build.sh
ditto -x -k desktop/build/Fileply-macOS-universal.zip desktop/build
desktop/build/Fileply.app/Contents/MacOS/Fileply --check-workspace
```

The last check uses an ephemeral web session and needs internet access. The zip uses an ad hoc signature for local testing. It has no Developer ID signature or Apple notarization. macOS may block a downloaded copy. Building locally is supported.

## Optional distribution build

Only a maintainer with a Developer ID Application certificate and an existing notarytool keychain profile can run `bash desktop/macos/notarize.sh`. Set `FILEPLY_IDENTITY` to the certificate name and `FILEPLY_NOTARY_PROFILE` to the profile name. The script signs a fresh build, submits the app to Apple, checks acceptance and validates the stapled ticket before producing `desktop/build/Fileply-macOS-notarized.zip`. The default build does not submit anything.

## What runs locally

Use **Watch folder** for JPEG, PNG or MP4. Choose separate input and output folders. The app checks top-level files every five seconds, waits for a stable size and modification time, and writes a new name for each result. Existing and new files are included. A failed file is skipped until modified or the job is restarted. Changing web tools does not interrupt it. Stop the task or quit the app to end the watch.

Use **Convert on Mac** at the top of the window. PDFKit merges PDFs in filename order. Image I/O exports single stills of up to 100 MP, correcting orientation. AVFoundation exports a compatible movie to medium-quality MP4. This may change dimensions, quality or file size. Check metadata and quality before sharing. Use a new destination filename.

The web workspace and native tools have independent file pickers. Only the native menu starts a native job. The embedded site cannot supply paths to the converter. Cancellation occurs at page boundaries for PDFs and may wait for a still image to finish. Native export does not preserve digital signatures or guarantee retention of document-level features. The desktop preview has no Windows or Linux build.
