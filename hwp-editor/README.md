# Hangul document editor

This folder is a build of [rhwp-studio 0.9.3](https://github.com/edwardkim/rhwp/tree/v0.9.3) by Edward Kim (MIT). Fileply opens it in an iframe from [js/tools/hwp-edit.js](../js/tools/hwp-edit.js), which handles choosing, saving and closing files.

Do not edit the built files. Change [fileply.patch](fileply.patch) or [BUILD.sh](BUILD.sh) and rebuild them with Node.js 24:

```bash
bash hwp-editor/BUILD.sh
```

## Changes from rhwp

- The 30 MB engine loads from the `@rhwp/core` package on jsDelivr with an integrity check. It is not stored here.
- Automatic drafts, recent documents and document history are off, so document contents are not kept in browser storage.
- The light theme is the default. Hamchorom fonts fall back to Noto Serif KR and Pretendard when they are not installed.
- The service worker, AI features, CanvasKit renderer, sample documents and two Cafe24 fonts are left out.

`blank.hwpx` is an empty document made with the same engine. It is not part of rhwp-studio.

## Licenses

- [rhwp license](licenses/rhwp-LICENSE.txt) and the [components it uses](licenses/THIRD_PARTY_LICENSES.md)
- [Font licenses](fonts/licenses) and the [source of each font](fonts/licenses/font-notices.json)
- [Embedding SDK license](sdk/LICENSE)

The PC apps do not include this folder. They link to the editor on fileply.kr.
