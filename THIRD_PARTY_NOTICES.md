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

Tools can fetch additional libraries, codecs, fonts and model data. See [conversion components](CONVERTERS.md), [library URLs](js/core/libs.js) and the [offline tool catalog](js/offline-tools.js). These downloads remain subject to their authors' terms. Check the relevant version and license before bundling any of them with a distribution.
