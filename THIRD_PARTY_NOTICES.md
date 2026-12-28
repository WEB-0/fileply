# Third-party notices · 외부 구성 요소

The [MIT license](LICENSE) covers Fileply's original code and documentation. The following components retain their own terms. Keep the original notices with any redistributed copies.

Fileply가 직접 작성한 코드와 문서에 MIT 라이선스를 적용합니다. 아래 구성 요소를 함께 배포할 때는 각 구성 요소의 라이선스와 고지문도 확인해 주세요.

| Component | Where it is used | Terms and source |
| --- | --- | --- |
| Fileply Pleat, a subset of Seoul Pleat | [Wordmark](assets/fileply-pleat.woff2) | [SIL OFL 1.1](assets/licenses/SeoulPleat-OFL.txt) · [Upstream](https://github.com/WEB-0/seoul-display-type/tree/c0c2f57273b2b9ee60d856f0d499ef9564d3e502) · [Subset script](scripts/subset_titles.py) |
| Gowun Batang subset | [Font conversion fixture](assets/studio-headings.woff2) | [SIL OFL 1.1](assets/licenses/gowun-batang.txt) · [Upstream](https://github.com/yangheeryu/Gowun-Batang) |
| pqoqubbw/icons | Selected icon paths adapted in [dom.js](js/core/dom.js) | [MIT, copyright pqoqubbw](assets/licenses/pqoqubbw-icons.txt) · [Upstream](https://github.com/pqoqubbw/icons) |
| GNU LibreDWG 0.15, dxf2dwg | Standalone WebAssembly command in [vendor/dxf2dwg](vendor/dxf2dwg) | [GPL-3.0-or-later](vendor/dxf2dwg/COPYING) · [Corresponding source and build instructions](vendor/dxf2dwg/README.md) |

## Windows desktop app

The Windows app redistributes the [Microsoft WebView2 SDK 1.0.2903.40](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40) loader and managed libraries. The executable includes the [license](desktop/windows/webview2/LICENSE.txt) and [third-party notices](desktop/windows/webview2/NOTICE.txt). The WebView2 Runtime is provided separately by Microsoft.

## Optional downloads

Image, PDF and slide or spreadsheet scan recognition use Tesseract language data for the selected language. Searchable Chinese and Japanese PDFs also use local subsets of Noto Sans [SC](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosanssc), [TC](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosanstc) or [JP](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosansjp). Each linked directory includes its SIL Open Font License. See [OCR languages and font sources](js/tools/_ocr-languages.js).

Tools can fetch additional libraries, codecs, fonts and model data. See [conversion components](CONVERTERS.md), [library URLs](js/core/libs.js) and the [offline tool catalog](js/offline-tools.js). These downloads remain subject to their authors' terms. Check the relevant version and license before bundling any of them with a distribution.
