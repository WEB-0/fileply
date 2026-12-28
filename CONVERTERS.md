# Conversion tools

Use [File conversions](https://fileply.kr/?lang=en#/tools/formats) to find the converters. The app loads versioned libraries from jsDelivr as needed. Files are processed locally. A first run needs internet access to load the libraries. The media engine downloads about 31 MB.

## Components

| Task | Engine | Output considerations |
| --- | --- | --- |
| STEP, IGES, BREP | [occt-import-js 0.0.23](https://www.npmjs.com/package/occt-import-js/v/0.0.23) | Curves become triangles. Design history is not preserved. |
| Mesh and GLB | [Three.js 0.180.0](https://www.npmjs.com/package/three/v/0.180.0), [glTF Transform 4.2.1](https://www.npmjs.com/package/@gltf-transform/core/v/4.2.1) | Static triangles. Check scale and axes. Use self-contained GLB and single-model 3MF. |
| DWG and DXF | [LibreDWG web 0.10.1](https://www.npmjs.com/package/@mlightcad/libredwg-web/v/0.10.1), [dxf 5.3.1](https://www.npmjs.com/package/dxf/v/5.3.1) | The [separate GNU LibreDWG command](vendor/dxf2dwg/README.md) writes DWG 2000 from DXF. The web reader converts back to DXF. Previews and printouts are scaled linework. |
| PowerPoint | [pptx-wasm 1.0.0](https://www.npmjs.com/package/pptx-wasm/v/1.0.0), [web-ppt 0.8.0](https://www.npmjs.com/package/@web-ppt/core/v/0.8.0) | Still images. Check fonts and embedded objects. |
| Video and audio | [FFmpeg WebAssembly core 0.12.10](https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10) | Large MP4 and WebM exports stream through Mediabunny 1.66.8 and WebCodecs. Actual limits depend on codecs, browser storage and memory. Download temporary results before leaving. Other FFmpeg exports may time out or exceed memory. |
| Camera RAW | [LibRaw-Wasm 1.6.0](https://github.com/ybouane/LibRaw-Wasm) | The worker loads on demand. Exposure and camera or automatic white balance are applied during development. The optional 16-bit RGB TIFF export keeps the decoder's samples without a canvas round trip. |
| Still images | [ImageMagick WASM 0.0.47](https://www.npmjs.com/package/@imagemagick/magick-wasm/v/0.0.47) | GIF and WebP conversions preserve frame sequences. The PSD layer tool uses ag-psd 34.4.1 to export raster layers and positions. Masks, effects and editable type do not round-trip. |
| Fonts | [fonteditor-core 2.6.3](https://www.npmjs.com/package/fonteditor-core/v/2.6.3) | WOFF and WOFF2 wrappers preserve the original outline type. |
| EPUB, web fonts and 3MF | [JSZip 3.10.1](https://www.npmjs.com/package/jszip/v/3.10.1), [fflate 0.8.2](https://www.npmjs.com/package/fflate/v/0.8.2) | EPUB text follows spine order. Extract pictures separately, sorted by file name. FB2 and unencrypted MOBI 6 text and CBZ picture books have dedicated paths. |
| Archives | [7z-wasm 1.2.0](https://www.npmjs.com/package/7z-wasm/v/1.2.0) | RAR is read-only. Use repacking to retain folder structure. |

The Hangul document reader and Word writer use the same rhwp and docx versions as the other tools in [libs.js](js/core/libs.js). Whole-document Word export reads tables and pictures from normalized HWPX. Ranged text export omits them. Page-image mode renders each selected page. PDF to Word can infer tables from gaps and append embedded images, but column boundaries need review. Named presets keep options in browser storage and omit input names, free text and files. Choose a non-sensitive preset name on shared devices.

## Optional models and network features

AI background removal and 3× enlargement use the [bundled ONNX models and runtime](THIRD_PARTY_NOTICES.md#on-device-image-models). The web app loads them from the Fileply origin on demand. The desktop workspace includes the files in its payload. WebAssembly SIMD support is required. Single-subject masks and reconstructed detail need visual review.

- [Multilingual E5](https://huggingface.co/Xenova/multilingual-e5-small) ranks up to 96 candidate passages. Citations are original text, with the page number. Scans require OCR first.
- [Whisper Tiny](https://huggingface.co/Xenova/whisper-tiny) transcribes on device. The model files download when requested. Check spelling and timestamps.
- Peer transfers require exchanging both QR codes or pasting both codes. No relay is configured. Networks that block direct peer connections may fail. A remote controls only the receiving player after opt-in. On-device voice control requires local browser support.
- The [Cloudflare speed test](https://github.com/cloudflare/speedtest) uses approximately 7 MB of synthetic traffic. No personal file data is needed.
- Android reports run in the browser. For a local test APK, use Python 3 with JDK 17 and [official bundletool 1.18.3](https://github.com/google/bundletool/releases/tag/1.18.3). Run `python3 scripts/universal_apk.py input.aab bundletool-all-1.18.3.jar test.apk`. Each run creates a temporary signing key. Use the normal Android release workflow for distribution.

## Verification

Run `npm run check`, `npm test` and `npm start`. With Chrome and playwright-core available, run these from another terminal.

```sh
node tests/export-layout.cjs
node tests/word-roundtrip.cjs
node tests/routes.cjs
node tests/raw-photo.cjs http://127.0.0.1:4173/ /path/to/photo.ARW
node tests/raw-depth.cjs http://127.0.0.1:4173/ /path/to/photo.ARW
node tests/offline.cjs
node tests/offline-tools.cjs
node tests/offline-ocr.cjs
node tests/word-pictures.cjs
node tests/scan-slides.cjs
node tests/multiple-tables.cjs
node tests/preset-transfer.cjs
node tests/rename-rules.cjs
node tests/photo-time.cjs
node tests/conversion.cjs
node tests/presets.cjs
node tests/start.cjs
node tests/favorites.cjs
```

The conversion tests generate small samples in a temporary browser context. For coverage of existing PDF editing and output tools open [the browser suite](http://localhost:4173/tests/browser.html). For manual checks, use a drawing with known dimensions, a presentation with installed and missing fonts, and a copy of a representative school document. Verify conversions in the destination application before sharing.
