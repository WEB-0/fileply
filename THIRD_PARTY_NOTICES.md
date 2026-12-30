# Third-party notices · 외부 구성 요소

The [MIT license](LICENSE) covers Fileply's original code and documentation. The following components retain their own terms. Keep the original notices with any redistributed copies.

Fileply가 직접 작성한 코드와 문서에 MIT 라이선스를 적용합니다. 아래 구성 요소를 함께 배포할 때는 각 구성 요소의 라이선스와 고지문도 확인해 주세요.

| Component | Where it is used | Terms and source |
| --- | --- | --- |
| Fileply Pleat, a subset of Seoul Pleat | [Wordmark](assets/fileply-pleat.woff2) | [SIL OFL 1.1](assets/licenses/SeoulPleat-OFL.txt) · [Upstream](https://github.com/WEB-0/seoul-display-type/tree/c0c2f57273b2b9ee60d856f0d499ef9564d3e502) · [Subset script](scripts/subset_titles.py) |
| Gowun Batang subset | [Font conversion fixture](assets/studio-headings.woff2) | [SIL OFL 1.1](assets/licenses/gowun-batang.txt) · [Upstream](https://github.com/yangheeryu/Gowun-Batang) |
| pqoqubbw/icons | Selected icon paths adapted in [dom.js](js/core/dom.js) | [MIT, copyright pqoqubbw](assets/licenses/pqoqubbw-icons.txt) · [Upstream](https://github.com/pqoqubbw/icons) |
| Three.js 0.180.0 | [3D viewer engine](js/studio/three.js) · [Build script](scripts/viewer-engine.mjs) | [MIT, copyright three.js authors](js/studio/three-LICENSE.txt) · [Source](https://github.com/mrdoob/three.js/tree/r180) |
| fflate 0.8.2 | [FBX decompression](js/studio/scene-loaders.js) and [3MF compression](js/studio/gltf-exporter.js) | [MIT, copyright Arjun Barrett](js/studio/fflate-LICENSE.txt) · [Source](https://github.com/101arrowz/fflate/tree/v0.8.2) |
| meshoptimizer 0.25.0 | [3D game mesh simplification](js/studio/meshopt.js) | [MIT, copyright Arseny Kapoulkine](js/studio/meshopt-LICENSE.txt) · [Source](https://github.com/zeux/meshoptimizer/tree/v0.25) |
| rhwp-studio and @rhwp/editor 0.9.3 | Hangul document editor in [hwp-editor](hwp-editor), with [Fileply's changes](hwp-editor/fileply.patch) | [MIT, copyright 2025-2026 Edward Kim](hwp-editor/licenses/rhwp-LICENSE.txt) · [Components it uses](hwp-editor/licenses/THIRD_PARTY_LICENSES.md) · [Source](https://github.com/edwardkim/rhwp/tree/v0.9.3) |
| Fonts in the Hangul document editor | D2Coding, Gowun, Happiness Sans, Nanum, Noto, Pretendard, Spoqa Han Sans, RHWP Public Batang, RHWP Old Hangul and Latin Modern Math in [hwp-editor/fonts](hwp-editor/fonts) | SIL OFL 1.1. Latin Modern Math uses the GUST Font License. · [License texts](hwp-editor/fonts/licenses) · [Sources](hwp-editor/fonts/licenses/font-notices.json) |
| GNU LibreDWG 0.15, dxf2dwg | Standalone WebAssembly command in [vendor/dxf2dwg](vendor/dxf2dwg) | [GPL-3.0-or-later](vendor/dxf2dwg/COPYING) · [Corresponding source and build instructions](vendor/dxf2dwg/README.md) |

## On-device image models

The web workspace includes these components in [vendor/photo-ai](vendor/photo-ai). The ONNX files are stored as Base64 in JSON so existing desktop clients can read them. The original model bytes are unchanged. Fileply decodes images, prepares model input and composes the final pixels locally.

- [ONNX Runtime Web 1.22.0](https://www.npmjs.com/package/onnxruntime-web/v/1.22.0) · [MIT license](vendor/photo-ai/onnxruntime-license.txt) · [third-party notices](vendor/photo-ai/ort-ThirdPartyNotices.txt). Includes the Wasm-only ES module, its loader and its SIMD Wasm binary.
- [U²-NetP](https://github.com/xuebinqin/U-2-Net) · [Apache License 2.0](vendor/photo-ai/apache-2.0.txt). [ONNX weights](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx) distributed by [rembg](https://github.com/danielgatis/rembg) · [MIT license](vendor/photo-ai/rembg-license.txt).
- [Super Resolution, sub-pixel CNN, opset 10](https://github.com/onnx/models/tree/main/validated/vision/super_resolution/sub_pixel_cnn_2016) · [Apache License 2.0](vendor/photo-ai/apache-2.0.txt). [Source model](https://media.githubusercontent.com/media/onnx/models/main/validated/vision/super_resolution/sub_pixel_cnn_2016/model/super-resolution-10.onnx).

## Windows desktop app

The Windows app redistributes the [Microsoft WebView2 SDK 1.0.2903.40](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40) loader and managed libraries. The executable includes the [license](desktop/windows/webview2/LICENSE.txt) and [third-party notices](desktop/windows/webview2/NOTICE.txt). The WebView2 Runtime is provided separately by Microsoft.

## Optional downloads

The 3D viewer loads [rhino3dm 8.4.0](https://www.npmjs.com/package/rhino3dm/v/8.4.0) for Rhino files ([MIT, Robert McNeel & Associates](https://github.com/mcneel/rhino3dm/blob/main/LICENSE)). FreeCAD and CAD viewing use the same JSZip and OCCT components as the [converters](CONVERTERS.md).

Image, PDF and slide or spreadsheet scan recognition use Tesseract language data for the selected language. Searchable Chinese and Japanese PDFs also use local subsets of Noto Sans [SC](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosanssc), [TC](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosanstc) or [JP](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosansjp). Each linked directory includes its SIL Open Font License. See [OCR languages and font sources](js/tools/_ocr-languages.js).

### HWP and HWPX documents

Fileply reads and writes Hangul documents with [rhwp](https://github.com/edwardkim/rhwp) by Edward Kim (MIT). rhwp carries this notice about its source material:

> 본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
>
> This product was developed with reference to Hancom's public documentation of the Hangul document file format (.hwp).

rhwp lists its own dependencies and references in [THIRD_PARTY_LICENSES.md](https://github.com/edwardkim/rhwp/blob/main/THIRD_PARTY_LICENSES.md). 한글, 한컴, HWP and HWPX are trademarks of Hancom Inc. Fileply is an independent project and is not affiliated with or endorsed by Hancom.

### Documents and text

| Component | Used for | License |
| --- | --- | --- |
| [rhwp 0.9.1](https://www.npmjs.com/package/@rhwp/core/v/0.9.1) | Reading, converting and saving HWP and HWPX documents | MIT, copyright 2025-2026 Edward Kim · [Source](https://github.com/edwardkim/rhwp) |
| [rhwp 0.9.3](https://www.npmjs.com/package/@rhwp/core/v/0.9.3) | Engine of the Hangul document editor | MIT, copyright 2025-2026 Edward Kim · [Source](https://github.com/edwardkim/rhwp/tree/v0.9.3) |
| [PDF.js 3.11.174](https://www.npmjs.com/package/pdfjs-dist/v/3.11.174) | PDF rendering and text extraction | Apache-2.0, Mozilla. Its Liberation and Foxit fonts and character maps have separate license files in the package. |
| [pdf-lib 1.17.1](https://www.npmjs.com/package/pdf-lib/v/1.17.1) and [fontkit 1.1.1](https://www.npmjs.com/package/@pdf-lib/fontkit/v/1.1.1) | Creating and editing PDFs | MIT, Andrew Dillon |
| [qpdf-wasm 0.3.1](https://www.npmjs.com/package/@neslinesli93/qpdf-wasm/v/0.3.1) | PDF repair, passwords and web optimization | ISC, Tommaso Pifferi. Contains [qpdf](https://github.com/qpdf/qpdf) (Apache-2.0). |
| [HarfBuzz.js 0.4.0](https://www.npmjs.com/package/harfbuzzjs/v/0.4.0) | Font subsets in PDFs | MIT, Ebrahim Byagowi |
| [docx 9.16.2](https://www.npmjs.com/package/docx/v/9.16.2) | Word export | MIT, Dolan Miu |
| [Mammoth 1.13.1](https://www.npmjs.com/package/mammoth/v/1.13.1) | Reading Word documents | BSD-2-Clause, Michael Williamson |
| [SheetJS 0.20.3](https://docs.sheetjs.com/) | Reading and writing spreadsheets | Apache-2.0, SheetJS LLC |
| [PptxGenJS 4.0.1](https://www.npmjs.com/package/pptxgenjs/v/4.0.1) | PowerPoint export | MIT, Brent Ely |
| [pptx-wasm 1.0.0](https://www.npmjs.com/package/pptx-wasm/v/1.0.0) and [web-ppt 0.8.0](https://www.npmjs.com/package/@web-ppt/core/v/0.8.0) | Reading PowerPoint files | MIT, Prabhanu and unStone |
| [Marked 18.4.0](https://www.npmjs.com/package/marked/v/18.4.0) | Markdown | MIT, MarkedJS and Christopher Jeffrey |
| [DOMPurify 3.5.1](https://www.npmjs.com/package/dompurify/v/3.5.1) | Sanitizing document HTML | Apache-2.0 or MPL-2.0, Cure53 |
| [jsdiff 8.0.2](https://www.npmjs.com/package/diff/v/8.0.2) | Text comparison | BSD-3-Clause, Kevin Decker |
| [mobi-parser 0.4.7](https://www.npmjs.com/package/@lingo-reader/mobi-parser/v/0.4.7) | Reading MOBI ebooks | MIT, hhk-png |
| [Tesseract.js 5.1.1](https://www.npmjs.com/package/tesseract.js/v/5.1.1), its [core](https://github.com/naptha/tesseract.js-core) and [language data](https://github.com/naptha/tessdata) | Text recognition | Apache-2.0. The language data packages are marked MIT. |
| [JSZip 3.10.1](https://www.npmjs.com/package/jszip/v/3.10.1) and [fflate 0.8.2](https://www.npmjs.com/package/fflate/v/0.8.2) | ZIP-based files and font compression | MIT, JSZip authors and Arjun Barrett |

### Images, media, drawings and archives

Copyleft licenses are shown in bold.

| Component | Used for | License |
| --- | --- | --- |
| [heic-to 1.6.7](https://www.npmjs.com/package/heic-to/v/1.6.7) | HEIC and HEIF photos | **LGPL-3.0**, Hopper Gee. Contains [libheif](https://github.com/strukturag/libheif). |
| [magick-wasm 0.0.47](https://www.npmjs.com/package/@imagemagick/magick-wasm/v/0.0.47) | Image formats | Apache-2.0, Dirk Lemstra. Contains ImageMagick. |
| [LibRaw-Wasm 1.6.0](https://www.npmjs.com/package/libraw-wasm/v/1.6.0) | Camera RAW | ISC, ybouane. Contains [LibRaw](https://github.com/LibRaw/LibRaw) (**LGPL-2.1 or CDDL-1.0**). |
| [ag-psd 34.4.1](https://www.npmjs.com/package/ag-psd/v/34.4.1) | PSD layers | MIT, Agamnentzar |
| [qrcode-generator 1.4.4](https://www.npmjs.com/package/qrcode-generator/v/1.4.4) and [jsQR 1.4.0](https://www.npmjs.com/package/jsqr/v/1.4.0) | Creating and reading QR codes | MIT, Kazuhiko Arase · Apache-2.0, jsQR authors |
| [FFmpeg core 0.12.10](https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10) | Video and audio | **GPL-2.0-or-later** · [Source](https://github.com/ffmpegwasm/ffmpeg.wasm) |
| [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8) | Large video exports | **MPL-2.0**, Vanilagy |
| [LibreDWG web 0.10.1](https://www.npmjs.com/package/@mlightcad/libredwg-web/v/0.10.1) | Reading DWG drawings | **GPL-3.0** · [Source](https://github.com/mlightcad/libredwg-web) |
| [dxf 5.3.1](https://www.npmjs.com/package/dxf/v/5.3.1) | Reading DXF drawings | MIT, Ben Nortier |
| [occt-import-js 0.0.23](https://www.npmjs.com/package/occt-import-js/v/0.0.23) | STEP, IGES and BREP models | **LGPL-2.1** · [Source](https://github.com/kovacsv/occt-import-js) |
| [glTF Transform 4.2.1](https://www.npmjs.com/package/@gltf-transform/core/v/4.2.1) | GLB models | MIT, Don McCurdy |
| [fonteditor-core 2.6.3](https://www.npmjs.com/package/fonteditor-core/v/2.6.3) | Font conversion | MIT, ecomfe |
| [7z-wasm 1.2.0](https://www.npmjs.com/package/7z-wasm/v/1.2.0) | Archives | **LGPL-2.1-or-later with the unRAR restriction**, Igor Pavlov · [Source](https://github.com/use-strict/7z-wasm) |

### Language models and fonts

| Component | Used for | License |
| --- | --- | --- |
| [Transformers.js 3.7.6](https://www.npmjs.com/package/@huggingface/transformers/v/3.7.6) | Running the models below | Apache-2.0, Hugging Face |
| [whisper-tiny](https://huggingface.co/Xenova/whisper-tiny) | Subtitles | Apache-2.0, OpenAI |
| [multilingual-e5-small](https://huggingface.co/Xenova/multilingual-e5-small) | Searching a PDF by question | MIT, from [intfloat](https://huggingface.co/intfloat/multilingual-e5-small) |
| [Pretendard 1.3.9](https://www.npmjs.com/package/pretendard/v/1.3.9) | Interface and exported PDFs | SIL OFL 1.1, Kil Hyung-jin |
| [Nanum Pen Script 5.3.0](https://www.npmjs.com/package/@fontsource/nanum-pen-script/v/5.3.0) | Handwritten signatures | SIL OFL 1.1, NHN Corporation |
| [Google Fonts](https://fonts.google.com/) in the [stamp maker](stamp/index.html) | Signatures and stamps | SIL OFL 1.1. Black Han Sans, Caveat, Do Hyeon, Dokdo, Gaegu, Gowun Batang, Jua, Kirang Haerang, Nanum Brush Script, Nanum Myeongjo, Nanum Pen Script, Noto Serif KR, Song Myung, Yeon Sung. |

These files come from jsDelivr, SheetJS, cdnjs, Google Fonts, Google's font repository or Hugging Face when a page or tool needs them. They are not stored in this repository and remain subject to their authors' terms. Check the relevant version and license before bundling any of them with a distribution. See also [conversion components](CONVERTERS.md), [library URLs](js/core/libs.js) and the [offline tool catalog](js/offline-tools.js).
