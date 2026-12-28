# Fileply

[한국어](README.md) · [日本語ガイド](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Try the Japanese beta](https://fileply.kr/?lang=ja)

[Releases](https://github.com/WEB-0/fileply/releases) · [Changes](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

[Simplified Chinese](https://fileply.kr/?lang=zh-CN) and [Traditional Chinese](https://fileply.kr/?lang=zh-TW) join Japanese as beta interfaces. Some advanced settings and help remain in English. Image OCR, scanned PDF recognition and scan detection for PowerPoint and Excel now support all three. A searchable Chinese or Japanese PDF needs a separate font download of around 10–18 MB. These languages are not part of the Korean and English offline OCR pack.

**PDF to Excel** recognizes year-first dates, currency amounts and percentages while keeping codes such as 001 as text. Disable automatic typing to preserve text. Borders and alignment apply to tables up to 30,000 cells.

In **Workflow**, use the arrows to set task order, then save a preset. In **Batch conversion**, add a sample for each file type and select the outputs. Browsers with directory access can apply those choices to a folder. Watch mode checks top-level files every 30 seconds for new names or changes in size or modification time as you switch tools in the same tab. Inactive tabs may pause. Stop from the banner or reload or close the tab.

In browsers with a save picker, **Create archive → ZIP to disk** reads 1 MiB at a time and stores up to 10,000 entries. Choose **Compress while writing** on supported browsers to use streaming DEFLATE. For multi-file results leave the ZIP limit blank and choose **Save to disk**. Use a new destination name.

[Get the desktop app](https://fileply.kr/?lang=en&install=1) and press `/` on files selected in Finder or Explorer while Fileply is running. No separate Fileply web app is required.

- [Mac installation options](https://fileply.kr/?lang=en&install=mac) · Install the **Mac app** to use `/` in Finder, or install the **web app** if you don’t need the Finder shortcut. Apple has not yet notarized the Mac app. On macOS 15 or later, open the DMG, drag Fileply to Applications and launch it. To use the shortcut, enable Accessibility for Fileply and allow Finder access if prompted. [Mac guide](desktop/finder/README.md)
- [Windows installation options](https://fileply.kr/?lang=en&install=windows) · The Microsoft Store release is in preparation. The web app works without the Explorer shortcut. For the shortcut, save Fileply.exe in a writable local folder such as Documents and double-click it. If WebView2 is missing, follow the runtime setup instructions. [Windows guide](desktop/windows/README.md)

**Automatic updates** apply to new workspaces as you open them. Store installations follow Microsoft Store update settings. For the direct EXE and Mac downloads, when an app update is ready, save your work and quit Fileply from its menu. Open it as usual to use the new app. On Mac, Fileply shows how to restore access if a shortcut permission is lost.

Fileply verifies its own update signatures before installation. [If you see a warning when you first open Fileply on Mac, read the guide](https://fileply.kr/?lang=en&install=mac&help=open). The direct Fileply.exe download has no publisher code signature. If Windows blocks the app or you are unsure of its source or integrity, [use the web version](https://fileply.kr/?lang=en). Browser storage is separate from desktop app storage.

[Files and privacy](https://fileply.kr/about/#privacy) explains local processing, stored notes and settings, downloads and sharing. [Review before sharing](https://fileply.kr/?lang=en#/share-check) helps check filenames, location data and PDF metadata.

## Choosing a conversion

- [PDF to PowerPoint](https://fileply.kr/?lang=en#/pdf-to-pptx) separates supported text, including rotated lines, into editable boxes. **Separate pictures, shapes and tables** lifts pictures, solid rectangles and ruled tables with rectangular cell merges and flat fills onto the slide. Overlapping graphics can move together as a single visible image. Compare table styles and alignment before sharing. Optional scan recognition reads high-confidence words on plain light backgrounds. Shapes and uncertain regions remain in the image. Check font substitution on the destination computer.
- [PDF to Excel](https://fileply.kr/?lang=en#/pdf-to-xlsx) detects merges in separate ruled tables and stacks them in reading order. Enable scan recognition for image-only pages. Faint lines and skewed scans can reduce accuracy. Turn detection off to compare the text-spacing approach. CSV cannot store merges.
- [Hangul to Word](https://fileply.kr/?lang=en#/hwp-batch) preserves basic text and paragraph styles, tables and supported pictures in whole-document exports. [Word to Hangul](https://fileply.kr/?lang=en#/word-batch) retains editable text, emphasis and basic tables. Local pictures are embedded in paragraphs and table cells. Unsupported pictures become descriptions.
- [Batch conversion](https://fileply.kr/?lang=en#/batch-convert) shows intermediate PDF or PNG steps. Rasterized pages lose editable text. You can process small JPG, PNG and WebP conversions in pairs, up to 6 MB per input.
- [Develop RAW](https://fileply.kr/?lang=en#/image-adjust) with exposure and white balance controls. Export 8-bit JPG, PNG or WebP, or save the current development as a 16-bit RGB TIFF before applying color filters. Full size is limited to 100 MB and 60 MP. Half size accepts up to 200 MB and 160 MP on supported hardware. If RAW decoding fails, you can opt into an embedded JPEG when available.
- [Photo metadata](https://fileply.kr/?lang=en#/image-exif) can shift JPEG capture times by minutes or assign one timestamp. This retains GPS and device details. Choose **Remove** to strip metadata.
- Export a named preset as JSON and import it in the same tool. Check the preset name before sharing. Use **Batch rename** in Work files or results to preview substitutions, prefixes, suffixes and sequence numbers.
- Once the footer says **Offline ready**, JPG, PNG and WebP conversion, resizing and compression work offline. Click the button to save or remove PDF, Hangul/Word, OCR and RAW tools individually. To recognize scans while exporting PPTX or Excel offline, save both PDF and OCR. Use **Install app** when offered or add the site to your home screen. AI models, protected PDFs and some fonts may need a connection. The offline cache excludes user files.
- Fileply uses the installation path as its app ID so it can coexist with other apps on the same domain. If an older installation appears alongside a new one, download your work before managing installed apps.

## Reusing settings

After a reload in a tool with presets, reselect your sources to reuse compatible options or choose **Start with defaults**. Temporary tab settings exclude files, names, passwords, text, page ranges and results.

**Size limits** in batch conversion lets you set separate MB limits per output and per ZIP. Over-budget JPGs and photos inside PDFs may be recompressed, including same-format outputs. Other formats are checked only. On multi-file results use **Check & split ZIP** to measure real ZIPs and download independent parts in order. Oversized single entries are identified for separate saving. Renaming a result invalidates the prepared archives.

Use **Replace file** to fix a failed batch entry in place. PDF and image compression, image resizing and conversion, and Hangul batch export let you download completed results first and retry just the failed inputs. Changing all settings starts a new run.

Use **Save settings** in a tool and open it again from **Favorites → My tasks** on Home. Select compatible files first or add them in the tool. Only the preset name and supported settings are saved in your browser. Avoid sensitive names. Select the preset and use the trash icon to delete it.

Search for **PDF under 5 MB**, **photo 500 KB** or **merge two files**. Fileply fills in the size for review before you run. Choose one combined PDF or a limit per file. A partial match shows the exact number of selected files it will use. Matching uses local rules and does not read file contents.

Select several PDFs, photos, Hangul documents or slides and choose **One PDF · 5 MB target**, or select **One PDF** in [Run tasks](https://fileply.kr/?lang=en#/workflow). Adjust the order and limit, then compare the combined PDF before and after compression. Slides become images. Enable **Keep searchable Hangul text** to include a text layer for Hangul inputs. Open **Pages by source** and select a page range to compare its first page before and after compression. You can open OCR with pages without detectable text preselected. Review the range for photos and blank pages. OCR checks its PDF against the same size limit when started from this report. If it goes over, choose **Use same limit** to open compression. Text detection does not guarantee accuracy or layout fidelity.

In [Compress PDF](https://fileply.kr/?lang=en#/compress), choose **By size** to set a per-file limit in MB. For 500 KB enter 0.5. The app tries up to three photo quality levels from the original, keeping text intact. If none fits, it shows the smallest result and the exact excess.

Attachment limits use decimal KB and MB. Large video exports ask before processing. Above 64 MiB, video editing and MP4/WebM conversion prefer temporary storage. If it cannot be opened, you can opt into memory processing at the risk of tab closure. Device transfers allow video up to 512 MB with both devices' consent above 128 MiB. Other files remain capped at 128 MiB.

[Open Fileply](https://fileply.kr/?lang=en) · [Tour the tools](https://fileply.kr/about/) · [한국어](README.md)

[![Fileply workspace with file selection, tool categories and favorites](assets/studio-en.png)](https://fileply.kr/about/)

Work with documents, pictures, audio, video and archives in your browser. Fileply groups 103 operations into 67 menus. Drop files on the home page to see actions for the whole selection. Combine DOCX files with PDFs or open Excel and text files individually. Document conversion happens in your browser. Device sharing sends only the files or text you choose to the paired browser. The speed test sends synthetic traffic to Cloudflare on request. The optional Android test build runs separately on your computer. Some tools download libraries, fonts or language data when you first open them.

[All tools](https://fileply.kr/?lang=en#/tools) has seven sections. On a phone, expand one section or search for a specific action. [Export PDF](https://fileply.kr/?lang=en#/pdf-to-image) keeps your page range as you switch between formats. Search for **Rotate pages** or save it as a favorite to go straight there. Choose a mode before loading a file for hands-on edits such as cropping and signing.

## Review a Hangul document

In [Hangul preview](https://fileply.kr/?lang=en#/hwp-to-pdf), open **Check layout** and select a page number to review tables, possible merged cells, footnotes, shapes, orientation changes and items crossing a page edge. A table spanning pages can resemble merged cells. Compare with the original for font substitution and clipping.

Choose **Add searchable text to PDF** in Hangul preview or Hangul batch conversion to overlay source text on the page image. You can also opt in when merging in file order or using One PDF with HWP or HWPX inputs. The first font download is about 3 MB. Pages with unsupported graphics, glyphs or unverified coordinates stay as images. Select **OCR image-only pages** to process those pages. Check recognition and copy order, especially for tables. Keep this option off for redacted documents.

Only nearby pages keep small preview bitmaps. The export resolution is independent. In Hangul preview, **Stop task** during PDF or PNG conversion returns to your settings after the current step. The [24-page test](tests/hwp-memory.cjs) covers scrolling, stopping, retry and cleanup in Chrome at an emulated 390px width. Memory and downloads on physical phones can differ.

[Six synthetic samples](tests/hwp-samples.js) cover HWP and HWPX. The [Chrome test](tests/hwp-quality.cjs) builds a separate reference PDF from fixed coordinates and checks page counts, dimensions and ink near both ends of each label. It does not certify full fidelity to Hancom Office.

## Scanned pages

With skipping enabled, [PDF OCR](https://fileply.kr/?lang=en#/ocr) checks for pages containing over 20 non-space characters before loading the engine. If every page qualifies, the engine is not loaded. On small screens and touch devices OCR handles one page at a time at up to 10 megapixels. For PDF or image OCR, **Stop task** returns to your settings after the current step. Partial results are discarded.

## Stop a merge or replace a source

If a source cannot be opened in Merge or Run tasks, use **Replace file** to swap it in place. Review the order and settings, then run again. **Stop task** returns to your settings at the next processing checkpoint. No partial PDF is saved.

## Work files

Use **Work files** in the header to add files, reuse originals and results from the shared file picker and result view, or download a selection as a ZIP. To use another tool, open its main file picker screen and choose **Work files**. An import button appears when that picker can accept the full selection. Removing a file from this list leaves the open editor unchanged. The language button carries files and selection order through a one-time, in-memory handoff in this tab. The handoff expires after 30 seconds. If it cannot start, Fileply keeps your current view open. Save results before reloading or closing the tab.

On the home screen, drop files anywhere or paste a copied screenshot with **Ctrl+V** or **⌘V**. When the search field has focus, paste edits the query.

Resume the current selection from the home screen. Picking new files starts a separate selection. Deselecting keeps files in the tray. Expand **More tools** for additional suggestions.

- Top picks use the file types, count, sizes and names on this device. A single PDF starts with editing, several with merging. A large PDF can put compression first. Names such as “scan” and “screenshot” can bring text recognition to the top.
- For a mixed selection, choose a file type to work with that subset. **All** restores the original order. **Convert**, **Edit** and **Privacy** appear when relevant.
- Use the search box to find a task such as signing or extracting text. Matches that take the whole selection appear first. Other tools open separately. After export, the last task helps determine what to suggest next.

Drop two photos or PDFs on the home screen to compare them. Select a single paired result to compare it with its source while both are in the tray. Choose **Compare** on a paired photo or PDF result, or select two images or PDFs in **Work files**. View them side by side, move the divider in **Overlay**, or step through PDFs. These are scaled previews. Password-protected PDFs are unavailable in this view.

[Review before sharing](https://fileply.kr/?lang=en#/share-check) checks names for likely numbers and emails, size (decimal KB), metadata in JPEG, PNG and WebP up to 64 MB, and PDF document properties. Review visible content, attachments and unsupported formats manually. Clean photo copies are re-encoded still images. Check a single photo or PDF in the result view. Application JPEGs are checked automatically. **Use neutral name** changes the name while preserving the exact bytes. A PDF copy without document metadata retains page content, attachments and annotation authors. Editing may invalidate digital signatures.

## Convert a mixed batch

Drop HWP, HWPX, PDFs and images together and choose [Batch converter](https://fileply.kr/?lang=en#/batch-convert). Choose a format per file or set a common target first. With the per-file limit blank, PDFs and photos already in the chosen format stay unchanged. Leave page ranges blank for all pages.

Each file runs separately. Stop after the active file, retry just the failed items or download completed outputs as a ZIP. Save results before leaving the page. HWP ↔ HWPX converts the whole document and may change formatting. Hangul pages become images in PDF. Text extraction requires selectable text.

## Merge two sample documents

1. [Open two sample files](https://fileply.kr/?lang=en&demo=orbit#/merge). The browser generates both pages locally.
2. Put **Orbits** before **Notes** and choose **Merge files**.
3. Download the two-page PDF. To save paper, open [multiple pages per sheet](https://fileply.kr/?lang=en#/nup) and add your download.

The app remembers your language choice in this browser. Switching languages restarts the tool. Finish active processing and save unsaved edits first. Text fields and page ranges are not restored. Language links override your preference for that visit. They change the interface and leave document text alone.

## Run locally

The Fileply wordmark uses Fileply Pleat, a [Seoul Pleat](https://github.com/WEB-0/seoul-display-type/tree/c0c2f57273b2b9ee60d856f0d499ef9564d3e502) subset. [Font license](assets/licenses/SeoulPleat-OFL.txt) · [Build script](scripts/subset_titles.py)

From the repository root, run `npm start` and open [the English app](http://localhost:4173/?lang=en) or [the introduction](http://localhost:4173/about/). You need Python 3 for the local server. No build step is required.

Run `npm run check` and `npm test` with a recent Node.js release. Open [the browser checks](http://localhost:4173/tests/browser.html) in a fresh browser profile and start the suite. See the [Korean guide](README.md) for library and asset details.

[Merge files](https://fileply.kr/?lang=en#/merge) accepts HWP, HWPX, PDFs and photos in the same list. HWP pages become images. Check line breaks before distributing a packet.

[Batch HWP conversion](https://fileply.kr/?lang=en#/hwp-batch) exports a PDF or plain text file per document, or a PNG per selected page. Download the results together as a ZIP.

[Images to HWPX](https://fileply.kr/?lang=en#/image-to-hwpx) puts one photo on each page. Optional headings use photo numbers or file names and remain editable as text.

[Fill an HWP template](https://fileply.kr/?lang=en#/hwp-copies) makes a separate HWPX file for each line. Enter the exact placeholder, such as `{{name}}`, then one name per line. Check the formatting before sharing.

With Chrome and playwright-core available, run `node tests/start.cjs http://localhost:4173/` against the local site. It checks a three-format PDF merge, sidebar navigation, selection and file handoff at five screen widths. The recent list stores tool IDs only.

## More file tools

[Open file conversions](https://fileply.kr/?lang=en#/tools/formats). Engines load on demand. See [dependencies and tests](CONVERTERS.md).

- [3D models](https://fileply.kr/#/model-convert) Convert STEP, IGES, BREP, STL, OBJ, PLY, GLB or 3MF to STL, OBJ, PLY, GLB or 3MF. Only the triangulated surface is kept. Check scale before printing.
- [DXF drawings](https://fileply.kr/#/drawing-convert) Export linework from text DXF to SVG, PNG or PDF. Dimensions, labels and other entities can be omitted.
- [Export PowerPoint](https://fileply.kr/#/slides-export) Choose slides from PPT, PPTX or PPSX for an image PDF, PNG or JPG. Check fonts and positions in legacy files.
- [Video and audio](https://fileply.kr/#/media-convert) Use FFmpeg to convert short clips to MP4, WebM or GIF and save audio as MP3, M4A, WAV, FLAC or OGG. Large MP4 and WebM exports use streamed browser storage and device codecs. The engine downloads about 31 MB on first use.
- [Hangul text export](https://fileply.kr/#/hwp-batch) Save selected HWP/HWPX pages as editable DOCX, Markdown or HTML. Images, table structure and styling are omitted.
- [Combine tasks](https://fileply.kr/#/workflow) Combine Hangul, photos, PDFs and slides. Optionally convert to grayscale, impose sheets, number and compress before exporting PDF, PPTX or images.
- [Fonts](https://fileply.kr/#/font-convert) Repackage TTF or OTF as WOFF or WOFF2, or recover the native format. Glyph outlines stay in their original format.
- [Create an EPUB](https://fileply.kr/#/ebook-create) Use Hangul, PDF, DOCX and TXT files as chapters in a text-based EPUB. Each file name becomes a chapter title.
- [Extract EPUB text](https://fileply.kr/#/ebook-export) Export unencrypted EPUB chapters in reading order as DOCX, Markdown, HTML or TXT. Images and styles are omitted.
- [Image formats](https://fileply.kr/#/image-convert) In addition to JPEG, PNG and WebP, save TIFF, BMP, AVIF, GIF, ICO, PSD, JXL, JP2, TGA, QOI, PPM, PBM, DDS, PCX, EXR and HDR. Use GIF or WebP to preserve animation. For PSD use the layer tool below.
- [Extract or repack](https://fileply.kr/#/archive-open) Open unencrypted, single-volume ZIP, 7Z, RAR and TAR files. Download files separately or preserve folders by repacking as ZIP, 7Z or TAR.
- [Create archive](https://fileply.kr/#/archive-create) Combine files into ZIP, 7Z or TAR. Up to 1,000 entries and 96 MB of input.
- [My presets](https://fileply.kr/#/image-compress) Choose settings after opening a file, then select **Save settings**. Presets stay in this browser and exclude files, file names, page ranges and document text.
- [DWG drawings](https://fileply.kr/#/dwg-convert) Convert DWG to DXF with the [LibreDWG web engine](https://github.com/mlightcad/libredwg-web). SVG, PNG and PDF show linework only. Check annotations and external references against the original.
- [Hangul to Word](https://fileply.kr/#/hwp-batch) Export editable tables and images or preserve pages as pictures.
- [Video editor](https://fileply.kr/#/video-edit) Choose bitrate and frame rate, mask areas, add captions and split clips.
- [DXF to DWG](https://fileply.kr/#/drawing-convert) Produce R2000 drawings using [GNU LibreDWG 0.15, source and license](vendor/dxf2dwg/README.md).
- [Layers and animation](https://fileply.kr/#/psd-layers) Export PSD to ORA or PNG bundles. Image conversion preserves frames between GIF and WebP.
- [More ebook formats](https://fileply.kr/#/ebook-export) Read unencrypted MOBI 6, FB2 and EPUB text, then export FB2, EPUB or Word.
- [Picture books](https://fileply.kr/#/comic-book) Export CBZ and EPUB pictures in file name order.
- [Ask a PDF](https://fileply.kr/#/pdf-ask) Quote passages with page numbers. The optional AI search downloads about 135 MB of language data on first use. Multilingual E5 compares up to 96 keyword matches.
- [Subtitles](https://fileply.kr/#/subtitles) Download Whisper Tiny (about 44 MB) on first use and transcribe on device to SRT or WebVTT.
- [Audio studio](https://fileply.kr/#/audio-edit) Trim sound and video, adjust EQ, reduce noise and remove silences. Stereo center reduction depends on the mix.
- [Screen recorder](https://fileply.kr/#/screen-record) Preview before recording. Camera, tab audio and microphone are optional.
- [Media player](https://fileply.kr/#/media-player) Playlist, tone controls, PiP, snapshots and browser-supported remote playback.
- [Device sharing](https://fileply.kr/#/device-link) Exchange codes directly on the same network to send files and text. Optional controls act only on the receiver player.
- [Application photos](https://fileply.kr/#/photo-form) Choose a Korean passport, driving licence, Q-Net, KHPLEI, Korean History or KCCI profile. Review face, background and exam rules at the linked official site. Density tags describe print size and cannot add detail. Enter the size limit from the application notice when the field is editable. Manual photo and signature modes remain available. Choose **ID photo sheets** on a profile result in the same tab to keep your crop. Confirm the suggested print size against your requirements. Leaving the crop and size unchanged embeds the exact JPEG in the print PDF.
- [Collage and social grid](https://fileply.kr/#/collage) Arrange photos and video or use the social tool for carousels and 3×3 grids.
- [Image resolution](https://fileply.kr/#/pdf-dpi) Report the effective DPI of standard PDF images or rasterize pages.
- [Batch Word conversion](https://fileply.kr/#/word-batch) Combine reflowed DOCX and PDF pages. PDF to Word optionally infers tables and appends embedded images.
- [Android packages](https://fileply.kr/#/android-package) Inspect APK and AAB size. Build a temporary test APK with the [local helper](scripts/universal_apk.py), Python 3, JDK 17 and [bundletool 1.18.3](https://github.com/google/bundletool/releases/tag/1.18.3).
- [Speed test](https://fileply.kr/#/network-check) Contacts Cloudflare with synthetic data only on explicit start.
- [Local notes](https://fileply.kr/#/notebook) Saved notes and attachments stay in this browser. Export before clearing site data.
- [Compare](https://fileply.kr/#/file-diff) View text, document and sheet differences by line and image differences by pixel.
- [Credit-weighted GPA](https://fileply.kr/#/grade-average) Anna University grade scales with links to the undergraduate regulations.
- [Blogger](https://fileply.kr/#/blog-theme) Export XML and a sample page with five original layouts and four palettes.
