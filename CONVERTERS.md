# Conversion tools

Search [All tools](https://fileply.kr/?lang=en#/tools) by format to find the converters. The app loads versioned libraries from jsDelivr as needed. Files are processed locally. A first run needs internet access to load the libraries. The media engine downloads about 31 MB.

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

## 3D viewer

The [3D viewer](https://fileply.kr/?lang=en#/model-viewer) opens one file at a time, up to 64 MiB and 1 million triangles. It renders locally with the bundled Three.js 0.180.0 and leaves the original file unchanged.

- STL, OBJ, PLY and 3DS coordinates are interpreted as millimeters. PLY point clouds are supported.
- DAE uses the COLLADA unit scale and displays meters. FBX uses its centimeter scale factor and displays millimeters. The viewer reads embedded resources only and never fetches external texture paths.
- BIM uses the dotbim JSON format in meters. Element transforms and element or face colors are supported.
- FCStd opens visible solid shapes saved in the FreeCAD archive. It uses JSZip and OCCT and does not run macros, recalculate features or follow external links.
- Rhino 3DM uses rhino3dm 8.4.0 to display meshes, curves, points and surfaces with stored render meshes. It converts standard model units to millimeters.
- GLB and glTF use meters. Embed all buffers and textures in the file.
- STEP/STP, IGES/IGS and BREP use OCCT. 3MF uses JSZip and can resolve nested parts inside Bambu Studio projects. The viewer reads geometry and placements only. It ignores printer settings, toolpaths, colors and filament mappings. The first use of each library requires an internet connection.

### Measure and inspect

For unitless models, choose the source unit (mm, cm, m or in) below the viewport. Check the Y/Z up axis before exporting. The two-point ruler measures straight-line distances in millimeters on the displayed geometry, including tessellated CAD surfaces. Snapping selects nearby triangle vertices. A PNG of the current view includes the active ruler or cut.

Choose an X, Y or Z section and enter an offset in mm from the minimum coordinate on that axis. The orange contours use the source axes. DXF and SVG export the section at 1:1 in mm. The corresponding planes are YZ, XZ and XY. Check for open paths and overlapping parts before cutting. Separate bodies are not merged.

### Output from the viewer

- The A4 landscape PDF is a raster reference sheet with aligned top, front and right orthographic views, overall dimensions and a separately fitted 3D inset. Print at 100% to preserve the stated scale. This and all 3D exports use the full model even when a section is active.
- Blender GLB uses meters and Y up. It includes supported materials and embedded textures up to 4096 pixels per side, without animation.
- Onshape and FreeCAD can receive a copy of the original STEP or IGES file. The viewer also offers the original 3DM for Onshape and FCStd or BREP for FreeCAD. For a single closed, consistently oriented mesh with up to 10,000 nondegenerate triangles it can generate a faceted STEP with planar faces. Curved surfaces and feature history cannot be recovered from a mesh. STL is available for mesh reference.
- Bambu Lab exports a centered, bed-aligned model in 3MF or STL (millimeters, Z up). The [P2S](https://blog.bambulab.com/the-icon-redefined-meet-the-p2s-a-completely-reengineered-version-of-the-ultra-productive-p1-series/) and [P3C](https://blog.bambulab.com/bambu-lab-p3c-brings-home-its-h3c-technology-at-half-the-price/) size checks use nominal 256 × 256 mm plates and respective heights of 256 and 260 mm. Size is preserved by default. For oversized parts, optional uniform scaling leaves 1 mm clearance at the sides and top.
- A basic edge and degeneracy check covers models up to 150,000 triangles. It does not detect self-intersections or repair the model. Select the correct machine, plate and filament in Bambu Studio and check clearances for supports, brims and purge towers before slicing. These files contain only model geometry. The uncompressed 3MF model XML is limited to 48 MiB on export.
- Use the downloaded files in the target application. Fileply does not connect to a CAD account or send the model to another service.

### Game assets in the 3D viewer

Open **Game assets** to prepare a GLB or a ZIP for import. Everything runs locally. Models use meters and Y up in GLB. The Unreal preview displays dimensions in centimeters. Verify the source units, up axis and scale first. The orange dot marks the pivot. Choose a preset or pick a point on the model.

- Compare the original and result from the same camera angle. The triangle count and reduction percentage describe the preview. The optional LOD package contains four files targeting 100%, 50%, 25% and 10%. The simplifier protects material boundaries and retains skinned meshes and morph targets at full resolution. Actual counts can vary. Texture limits apply to the longest edge.
- Unity uses glTFast. Optionally include the Editor script once in the project, select Model_LOD0.glb and choose **Assets → Fileply → Create Prefab**. Keep the matching LOD and collider files together in their own model directory.
- Unreal Engine can receive a merged static mesh and a named UCX collision mesh in the first GLB. Enable collision import by mesh name. The Nanite checklist flags translucent materials, skinned meshes and morph targets for review in the engine. Animated or incompatible models get a separate Collider.glb for manual setup.
- Godot collision helpers use the -convcolonly suffix. Enable the optional -navmesh copy only for walkable surfaces.
- Models with supported animation clips expose playback, speed, seeking and a rest pose. Game export can include supported tracks. Check the preview for skipped tracks. Measurements and geometry exports use the rest pose.
- Sprites and icons render the resting model on a transparent background. Save an icon, a directional sheet or a ZIP of individual PNGs. The frames represent viewing directions around the model.

### Create a GIF from images

Choose **Images → Create a GIF from images**. One image can zoom or pan. With two to forty images, drag thumbnails or use the arrows to arrange the slides, then choose cuts or crossfades. Each slide includes its transition in the selected duration. Animated inputs contribute only their first frame.

The preview and exported loop use the same timing, aspect ratio and background color. The first image sets the default aspect ratio. Use **Fit entire image** to show the whole picture or **Fill frame** to crop its edges. GIFs have a solid background and a long edge of 320 to 960 pixels. Encoding runs locally.

### Create a GIF from a video

Choose **Media → Create a GIF from a video**. Use a file your browser can play. Drag the timeline handles, enter seconds to two decimal places or pause the video and mark either endpoint. **Loop selection** previews the chosen interval. You can also send a range from the video editor with **Make GIF from clip** when captions, masking and splitting are off.

The initial selection covers up to five seconds. Choose a long edge of 240 to 960 pixels and a frame rate of 1 to 24 fps. The tool displays the maximum clip length when the selection exceeds 400 frames or 96 million pixels across all frames. Video decoding and GIF encoding run locally. The GIF loops without sound.

### GIF and animation in the 3D viewer

**GIF** opens a local preview. Choose a spin, vertical float or side-to-side tilt, then set the loop duration and adjust the camera. The viewer renders a seamless loop at 12 fps in the browser. Choose 256, 384 or 512 pixels per side and a background color. Closing the window cancels an in-progress export.

- **Animation** can also save a GLB with a single whole-object motion. Use Game assets to retain the original skeleton and animation clips.
- **Prepare model** merges visible surfaces in their rest pose into a centered, Y-up GLB in meters. It removes skeletons and clips, bakes morphs and limits texture edges to 2048 pixels.
- **Reference images** saves front, right, back and left orthographic views at the same scale as four 1024 × 1024 PNGs. Select an image to save it individually or download all four as a ZIP.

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
node tests/offline-update.cjs
node tests/cut-pages.cjs
node tests/diff-scans.cjs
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
