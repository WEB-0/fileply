# Fileply for Mac · Preview

Apple Silicon과 macOS 15 이상에서 사용할 수 있습니다. 상단의 **Mac에서 변환**은 웹 연결 없이 실행됩니다. PDF는 파일 이름순으로 합칩니다. 사진 한 장은 PNG 또는 JPEG로, 동영상은 지원되는 경우 중간 품질 MP4로 바꿉니다. 변환에 성공한 뒤 새 이름으로 저장합니다.

중앙의 작업 공간은 WKWebView로 [웹 앱](https://web-0.github.io/fileply/)을 엽니다. 첫 실행에는 인터넷 연결이 필요합니다. 웹 앱과 Mac 변환기의 파일 선택은 서로 독립적입니다.

## Build on Apple Silicon

Use Xcode Command Line Tools with the macOS 15 SDK or later. From the repository root run

```sh
bash desktop/macos/check.sh
bash desktop/macos/build.sh
ditto -x -k desktop/build/Fileply-macOS-arm64.zip desktop/build
desktop/build/Fileply.app/Contents/MacOS/Fileply --check-workspace
```

The last check uses an ephemeral web session and needs internet access. The zip uses an ad hoc signature for local testing. It has no Developer ID signature or Apple notarization. macOS may block a downloaded copy. Building locally is supported.

## What runs locally

Use **Convert on Mac** at the top of the window. PDFKit merges PDFs in filename order. Image I/O exports single stills of up to 100 MP, correcting orientation. AVFoundation exports a compatible movie to medium-quality MP4. This may change dimensions, quality or file size. Check metadata and quality before sharing. Use a new destination filename.

The web workspace and native tools have independent file pickers. Only the native menu starts a native job. The embedded site cannot supply paths to the converter. Cancellation occurs at page boundaries for PDFs and may wait for a still image to finish. Native export does not preserve digital signatures or guarantee retention of document-level features. The desktop preview has no Windows or Linux build.
