# Fileply 1.1.0

[한국어](https://web-0.github.io/fileply/?lang=ko) · [English](https://web-0.github.io/fileply/?lang=en) · [日本語](https://web-0.github.io/fileply/?lang=ja) · [简体中文](https://web-0.github.io/fileply/?lang=zh-CN) · [繁體中文](https://web-0.github.io/fileply/?lang=zh-TW)

- **중국어 화면과 글자 인식** · 왼쪽 메뉴에서 간체·번체를 선택할 수 있습니다. 사진과 스캔 PDF, Excel·PowerPoint의 스캔 인식에 중국어 두 종류와 일본어를 추가했습니다. 검색 가능한 PDF를 만들 때는 해당 언어의 글꼴도 받습니다. 일본어와 중국어는 일부 도움말과 고급 설정에 영어가 남아 있는 베타 버전입니다.
- **PDF → PowerPoint** · 직사각형으로 병합한 셀을 표로 옮기고 단색 배경과 글자색을 유지합니다. 겹친 그림은 함께 이동할 수 있도록 보이는 부분을 한 장으로 묶습니다. 불규칙한 표와 복잡한 배경은 그림으로 남을 수 있습니다.
- **폴더 자동 변환** · 지원 브라우저에서 다른 도구로 이동해도 반복 확인이 이어집니다. 상단에서 즉시 확인하거나 중지할 수 있습니다. 탭을 닫거나 새로고침하면 종료합니다. 비활성 탭에서는 지연될 수 있습니다.
- **대용량 ZIP** · 지원 브라우저에서는 저장하면서 압축할 수 있습니다. 저장 위치에 충분한 여유 공간이 필요합니다. 4GiB를 넘는 파일로 ZIP64의 압축과 무압축 저장을 점검했습니다.
- **Mac 미리보기** · macOS 15 이상에서 Apple Silicon과 Intel용 실행 파일을 함께 제공합니다. 상단 Mac 전용 메뉴에서 사진과 동영상 폴더를 선택하면 웹 도구와 독립적으로 확인합니다. 앱을 종료하면 중지합니다. 개발용 임시 서명만 있어 macOS가 다운로드한 앱을 차단할 수 있습니다.

The Mac preview is a universal binary for macOS 15 or later. It has an ad hoc signature, no Developer ID signature and no Apple notarization. macOS may block downloaded copies. [Build instructions](https://github.com/WEB-0/fileply/blob/main/desktop/macos/README.md)

# Fileply 1.0.0

## 웹 작업 공간

- [PDF → PowerPoint](https://github.com/WEB-0/fileply/pull/181)에서 그림과 단색 직사각형, 선으로 구분된 단순한 표를 별도 개체로 편집할 수 있습니다. 겹치거나 복잡한 요소는 배경에 남을 수 있습니다.
- [PDF → Excel](https://github.com/WEB-0/fileply/pull/185)에서 금액·백분율·연도부터 쓰는 날짜를 계산 가능한 값으로 변환합니다. 001 같은 코드는 문자열로 보존합니다. 표를 전부 텍스트로 내보낼 수도 있습니다.
- [대용량 ZIP](https://github.com/WEB-0/fileply/pull/183)은 저장 위치를 선택할 수 있는 브라우저에서 파일을 1MiB씩 읽어 압축 없이 묶습니다. 여러 결과물을 디스크로 바로 내보낼 수도 있습니다.
- [작업 순서와 폴더 변환](https://github.com/WEB-0/fileply/pull/184)에서 흑백, 모아 찍기, 쪽 번호, 압축 순서를 저장할 수 있습니다. 폴더 선택을 지원하는 브라우저에서는 일괄 변환 화면을 열어 둔 동안 입력 폴더 바로 아래의 새 파일과 변경된 파일을 30초마다 확인할 수 있습니다.
- [일본어 베타](https://github.com/WEB-0/fileply/pull/186)로 작업 공간, 추천, 도구 목록, 주요 조작을 제공합니다. 일부 세부 설정은 영어로 표시됩니다.

## Mac 미리보기

[Mac 앱](https://github.com/WEB-0/fileply/pull/182)은 Apple Silicon과 macOS 15 이상에서 실행됩니다. 웹 작업 공간을 열려면 인터넷 연결이 필요합니다. **Mac에서 변환** 메뉴에서는 오프라인으로 PDF 합치기, PNG·JPEG 변환, 지원 동영상의 MP4 변환을 할 수 있습니다.

개발용 임시 서명만 포함합니다. Apple Developer ID 서명과 공증이 없어 macOS가 다운로드한 앱을 차단할 수 있습니다. [소스에서 빌드하기](https://github.com/WEB-0/fileply/blob/v1.0.0/desktop/macos/README.md)

## Open source

Fileply's original code and documentation are released under [MIT](https://github.com/WEB-0/fileply/blob/v1.0.0/LICENSE). [Third-party notices](https://github.com/WEB-0/fileply/blob/v1.0.0/THIRD_PARTY_NOTICES.md) · [Contributing](https://github.com/WEB-0/fileply/blob/v1.0.0/CONTRIBUTING.md)
