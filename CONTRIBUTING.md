# Contributing to Fileply · 기여 안내

## 처음 기여하기

1. [이슈](https://github.com/WEB-0/fileply/issues)에서 같은 문제가 있는지 확인합니다. 화면 크기와 브라우저, 재현 순서, 예상 결과와 실제 결과를 적어 주세요. 실제 개인 문서 대신 내용을 지운 예시나 새로 만든 파일을 사용해 주세요.
2. 저장소를 포크하고 최신 `main`에서 브랜치를 만듭니다. 번역, 설명 수정, 작은 오류 재현 테스트도 환영합니다.
3. 아래 명령으로 로컬에서 실행하고 변경한 작업을 확인합니다. PR에는 변경 이유와 테스트 결과를 적고, 화면을 바꿨다면 작은 화면과 큰 화면에서 확인해 주세요.

## Local setup

Fork the repository and start a branch from the current `main`. Use Node.js 20 or later and Python 3. The web app runs directly from the checkout. Some tools fetch dependencies on first use.

```sh
npm run check
npm test
npm start
```

Open [the workspace](http://localhost:4173/) and [the browser checks](http://localhost:4173/tests/browser.html). Click **검사 시작** to run the PDF and SVG checks. Use synthetic files and check the output as well as the preview.

For automated browser checks, leave the server running. With Google Chrome installed, open another terminal in the same directory and run the relevant test. For example, to check editable slides and the Japanese UI, run

```sh
npm install --no-save --package-lock=false playwright-core
node tests/slide-objects.cjs http://localhost:4173/
node tests/japanese.cjs http://localhost:4173/
```

For the rename checks, install `jszip` alongside `playwright-core` and run `node tests/batch-rename.cjs` and `node tests/official-rename.cjs` with the local server running. Both checks compare every downloaded ZIP entry with its original bytes. You can also pass a local server URL or the corresponding standalone HTML file URL.

To verify ZIP64 across the 4 GiB boundary, run `node scripts/check-zip64.mjs` with Node.js 22+, Python 3 and at least 11 GiB of free temporary space. It creates a sparse input file and checks stored and compressed archives with an independent reader.

For Swift changes see the [Mac build and checks](desktop/macos/README.md).

## Where to make a change

- [Tool names and categories](js/registry.js), [grouped modes](js/groups.js), [tool implementations](js/tools) and [shared code](js/core).
- [English strings](js/lang-en.js), [Japanese](js/lang-ja.js), [Simplified Chinese](js/lang-zh-cn.js) and [Traditional Chinese](js/lang-zh-tw.js). Preserve placeholder numbers. Translate interface text only. Leave filenames and document contents untouched.
- When changing a cached module, raise its version in the [import map](index.html) and test a reload with the [offline worker](sw.js) enabled. `npm test` names changed files whose version stayed the same.
- Keep each PR focused. Include a reproduction, what changed, tests run and any limitations. For layout changes check narrow and wide screens. Remove personal information from screenshots and test data.
- Contribute work that you have the right to share under the [project license](LICENSE). For external material include its source, version and [license notices](THIRD_PARTY_NOTICES.md).
