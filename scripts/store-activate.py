"""Apply the one-time website change after the workflow verifies the public listing."""
from pathlib import Path
import re
import sys
import tempfile


PRODUCT_ID = '9P96N0CDM12D'
STORE = f'[Microsoft Store](https://apps.microsoft.com/detail/{PRODUCT_ID})'
EDITS = {
    'README.md': [(
        'Microsoft Store 배포를 준비하고 있습니다. 웹앱은 탐색기 단축키 없이 사용할 수 있습니다. '
        '단축키를 쓰려면 Fileply.exe를 내 문서처럼 저장할 수 있는 폴더에 두고 두 번 클릭하세요.',
        f'{STORE}에서 Fileply를 설치하고 시작 메뉴에서 한 번 실행하세요. '
        '앱이 실행 중일 때 탐색기에서 파일을 선택하고 `/`를 누르면 됩니다. '
        '웹앱은 탐색기 단축키 없이 사용할 수 있습니다. 직접 받은 Fileply.exe는 내 문서 같은 폴더에 저장하고 두 번 클릭하세요.',
    )],
    'README.en.md': [(
        'The Microsoft Store release is in preparation. The web app works without the Explorer shortcut. '
        'For the shortcut, save Fileply.exe in a writable local folder such as Documents and double-click it.',
        f'Install Fileply from the {STORE} and open it once from Start. '
        'While it’s running, select files in Explorer and press `/`. The web app works without the Explorer shortcut. '
        'For a direct download, save Fileply.exe in a writable local folder such as Documents and double-click it.',
    )],
    'desktop/windows/README.md': [
        ('[Fileply.exe](https://fileply.kr/downloads/Fileply.exe)를 내 문서처럼 사용자가 저장할 수 있는 로컬 폴더에 두고 실행하세요. 별도 설치나 관리자 권한이 필요하지 않습니다.',
         f'{STORE}에서 Fileply를 설치하고 시작 메뉴에서 한 번 실행하세요. '
         '직접 받은 [Fileply.exe](https://fileply.kr/downloads/Fileply.exe)는 내 문서 같은 폴더에 저장하고 두 번 클릭하세요.'),
        ('## Microsoft Store 배포 준비', '## Microsoft Store 앱'),
        ('[설치 화면](https://fileply.kr/?lang=ko&install=windows)에 Microsoft Store 버튼이 표시되면 스토어에서 설치할 수 있습니다. 스토어 앱도 먼저 한 번 실행해야 탐색기와 바탕 화면에서 단축키를 쓸 수 있습니다.',
         '스토어 앱을 설치하면 별도로 Fileply.exe를 받을 필요가 없습니다.'),
    ],
    'js/install.js': [("const storeProductId = '';", f"const storeProductId = '{PRODUCT_ID}';")],
}


def activate(root):
    # Check the entire patch before changing any tracked file. Never follow a
    # link to a different part of the checkout or guess at an edited paragraph.
    edits = {}
    for name in [*EDITS, 'index.html']:
        path = root / name
        if path.resolve() != path or not path.is_file():
            raise ValueError(f'Unsafe or missing file: {name}')
        original = path.read_bytes()
        text = original.decode('utf-8')
        if name == 'js/install.js' and (
            text.count('const storeProductId') != 1 or "const storeProductId = '';" not in text.splitlines()
        ):
            raise ValueError('Expected one empty Store product ID')
        if name == 'index.html':
            matches = re.findall(r'"\./js/install\.js": "\./js/install\.js\?v=([1-9][0-9]*)"', text)
            if len(matches) != 1 or text.count('"./js/install.js"') != 1:
                raise ValueError('Expected a single versioned install.js import')
            version = matches[0]
            changes = [(f'"./js/install.js?v={version}"', f'"./js/install.js?v={int(version) + 1}"')]
        else:
            changes = EDITS[name]
        for before, after in changes:
            if text.count(before) != 1 or after in text:
                raise ValueError(f'Unexpected or already activated content: {name}')
            text = text.replace(before, after)
        edits[path] = (original, text.encode('utf-8'))

    # Stage on the same filesystem so no reader can see a truncated file.
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        staged = {}
        for path, (_, updated) in edits.items():
            new = Path(tmp) / str(len(staged))
            new.write_bytes(updated)
            new.chmod(path.stat().st_mode & 0o777)
            staged[path] = new
        replaced = []
        try:
            for path, new in staged.items():
                if path.resolve() != path or path.read_bytes() != edits[path][0]:
                    raise ValueError(f'{path} changed during activation')
                new.replace(path)
                replaced.append(path)
        except (OSError, ValueError):
            for path in reversed(replaced):
                path.write_bytes(edits[path][0])
            raise


if __name__ == '__main__':
    if len(sys.argv) != 1:
        sys.exit('Usage: python3 scripts/store-activate.py')
    try:
        activate(Path(__file__).resolve().parents[1])
    except (OSError, ValueError) as error:
        sys.exit(f'Store activation stopped: {error}')
    print(f'Enabled Microsoft Store product {PRODUCT_ID} in the local checkout.')
