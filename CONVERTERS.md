# Conversion tools

Use [File conversions](https://web-0.github.io/pdf-studio/?lang=en#/tools/formats) to find the converters. The app loads versioned libraries from jsDelivr as needed. Files are processed locally. A first run needs internet access to load the libraries. The media engine downloads about 31 MB.

## Components

| Task | Engine | Output considerations |
| --- | --- | --- |
| STEP, IGES, BREP | [occt-import-js 0.0.23](https://www.npmjs.com/package/occt-import-js/v/0.0.23) | Curves become triangles. Design history is not preserved. |
| Mesh and GLB | [Three.js 0.180.0](https://www.npmjs.com/package/three/v/0.180.0), [glTF Transform 4.2.1](https://www.npmjs.com/package/@gltf-transform/core/v/4.2.1) | Static triangles. Check scale and axes. Use self-contained GLB and single-model 3MF. |
| DWG and DXF | [LibreDWG web 0.10.1](https://www.npmjs.com/package/@mlightcad/libredwg-web/v/0.10.1), [dxf 5.3.1](https://www.npmjs.com/package/dxf/v/5.3.1) | DWG can be converted to DXF. Previews and printouts are scaled linework. |
| PowerPoint | [pptx-wasm 1.0.0](https://www.npmjs.com/package/pptx-wasm/v/1.0.0), [web-ppt 0.8.0](https://www.npmjs.com/package/@web-ppt/core/v/0.8.0) | Still images. Check fonts and embedded objects. |
| Video and audio | [FFmpeg WebAssembly core 0.12.10](https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10) | Short clips up to 200 MB. Conversion may time out on slow devices. |
| Still images | [ImageMagick WASM 0.0.47](https://www.npmjs.com/package/@imagemagick/magick-wasm/v/0.0.47) | One frame in the canvas color space. No layered output. |
| Fonts | [fonteditor-core 2.6.3](https://www.npmjs.com/package/fonteditor-core/v/2.6.3) | WOFF and WOFF2 wrappers preserve the original outline type. |
| EPUB, web fonts and 3MF | [JSZip 3.10.1](https://www.npmjs.com/package/jszip/v/3.10.1), [fflate 0.8.2](https://www.npmjs.com/package/fflate/v/0.8.2) | EPUB conversion uses the text in reading order. |
| Archives | [7z-wasm 1.2.0](https://www.npmjs.com/package/7z-wasm/v/1.2.0) | RAR is read-only. Use repacking to retain folder structure. |

The Hangul document reader and Word writer use the same rhwp and docx versions as the other tools in [libs.js](js/core/libs.js). Conversions to editable documents use the extracted text. Named presets keep options in browser storage and omit input names, free text and files. Choose a non-sensitive preset name on shared devices.

## Verification

Run `npm run check`, `npm test` and `npm start`. With Chrome and playwright-core available, run these from another terminal.

```sh
node tests/conversion.cjs
node tests/presets.cjs
node tests/start.cjs
node tests/favorites.cjs
```

The conversion tests generate small samples in a temporary browser context. For coverage of existing PDF editing and output tools open [the browser suite](http://localhost:4173/tests/browser.html). For manual checks, use a drawing with known dimensions, a presentation with installed and missing fonts, and a copy of a representative school document. Verify conversions in the destination application before sharing.
