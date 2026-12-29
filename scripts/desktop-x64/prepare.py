"""Stage an unpublished AnyCPU preview and its offline Windows x64 tests on Ubuntu."""
from hashlib import file_digest
from pathlib import Path
from shutil import copyfile
from subprocess import check_output, run
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
NUGET = 'https://api.nuget.org/v3-flatcontainer'
NODE = 'node-v24.24.0-win-x64'
TEST_PACKAGES = ('playwright-core@1.62.1', 'jszip@3.10.1', 'occt-import-js@0.0.23', 'rhino3dm@8.4.0')


def digest(file):
    with file.open('rb') as stream:
        return file_digest(stream, 'sha256').hexdigest()


def download(work, url, expected):
    archive = work / url.rsplit('/', 1)[1]
    run(['curl', '--fail', '--silent', '--show-error', '--location', '--proto', '=https',
         '--retry', '3', '--max-time', '180', '--output', archive, url], check=True)
    if digest(archive) != expected:
        raise ValueError(f'Unexpected SHA-256 for {archive.name}')
    return archive


def nuget(work, name, version, expected):
    url = f'{NUGET}/{name}/{version}/{name}.{version}.nupkg'
    with ZipFile(download(work, url, expected)) as package:
        package.extractall(work / name)
    return work / name


def compiler():
    # Resolve Roslyn from an installed SDK, including runners with multiple SDKs.
    for line in reversed(check_output(['dotnet', '--list-sdks'], text=True).splitlines()):
        version, _, location = line.partition(' [')
        if location.endswith(']'):
            csc = Path(location[:-1]) / version / 'Roslyn/bincore/csc.dll'
            if csc.is_file():
                return csc
    raise RuntimeError('A .NET SDK with Roslyn is required')


def build_preview(work, source, exe):
    csc = compiler()
    refs = nuget(work, 'microsoft.netframework.referenceassemblies.net48', '1.0.3',
                 '8a7e348538e7eb91351696911689f49e3d4f63f8bab517432bbe159b8b1104a2')
    net48 = refs / 'build/.NETFramework/v4.8'
    sdk = nuget(work, 'microsoft.web.webview2', '1.0.2903.40',
                'ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74')
    site = work / 'Fileply.Site.zip'
    run([sys.executable, 'scripts/desktop-site.py', site], cwd=source, check=True)

    # Match desktop/windows/build.ps1 -Preview. Only reference Framework assemblies.
    windows = source / 'desktop/windows'
    args = ['dotnet', csc, '-noconfig', '-nostdlib+', '-nologo', '-target:winexe',
            '-platform:anycpu', '-optimize+', '-langversion:7.2', '-deterministic+',
            '-codepage:65001', '-define:FILEPLY_PREVIEW', f'-out:{exe}',
            f'-win32icon:{windows}/Fileply.ico',
            '-resource:desktop/updates/public.xml,Fileply.Public.xml',
            '-resource:desktop/updates/native.xml,Fileply.Native.xml',
            f'-resource:{site},Fileply.Site.zip',
            f'-resource:{sdk}/LICENSE.txt,WebView2.LICENSE.txt',
            f'-resource:{sdk}/NOTICE.txt,WebView2.NOTICE.txt']
    for name in ('mscorlib', 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms',
                 'System.Net.Http', 'System.IO.Compression', 'System.IO.Compression.FileSystem'):
        args.append(f'-r:{net48}/{name}.dll')
    for part in ('Core', 'WinForms'):
        dll = sdk / f'lib/net462/Microsoft.Web.WebView2.{part}.dll'
        args.extend([f'-r:{dll}', f'-resource:{dll},{dll.name}'])
    for arch in ('x64', 'x86', 'arm64'):
        loader = sdk / f'runtimes/win-{arch}/native/WebView2Loader.dll'
        args.append(f'-resource:{loader},Fileply.Loader.{arch}.dll')
    run([*args, *sorted(windows.glob('*.cs'))], cwd=source, check=True)

    # Check the same length-prefixed ZIP read by tests/windows-preview.cjs.
    data = exe.read_bytes()
    start = data.index(b'PK\x03\x04')
    size = int.from_bytes(data[start - 4:start], 'little')
    if data[start:start + size] != site.read_bytes():
        raise ValueError('Embedded workspace differs from the checkout')
    print(f'Preview SHA-256 {digest(exe)}')


def test_tools(work, kit):
    node = download(work, f'https://nodejs.org/dist/v24.24.0/{NODE}.zip',
                    '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc')
    (kit / 'node').mkdir()
    with ZipFile(node) as archive:
        for name in ('node.exe', 'LICENSE', 'README.md'):
            (kit / 'node' / name).write_bytes(archive.read(f'{NODE}/{name}'))
    python = download(work, 'https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip',
                      '9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38')
    with ZipFile(python) as archive:
        archive.extractall(kit / 'python')
    # Pure JS/WASM packages. Avoid Unix .bin symlinks on the Windows test volume.
    run(['npm', 'install', '--no-save', '--no-package-lock', '--no-bin-links', '--ignore-scripts',
         '--no-audit', '--no-fund', '--os=win32', '--cpu=x64', *TEST_PACKAGES],
        cwd=kit / 'source', check=True)


def prepare(destination):
    if destination.exists() and (not destination.is_dir() or any(destination.iterdir())):
        raise ValueError(f'Expected an empty destination: {destination}')
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as temp:
        work = Path(temp)
        kit = work / 'kit'
        source = kit / 'source'
        # Include published downloads for launch-files.test.js, never .git or untracked files.
        tracked = check_output(['git', 'ls-files', '-z'], cwd=ROOT).decode().split('\0')
        for name in filter(None, tracked):
            if any(part.startswith('.') for part in Path(name).parts):
                continue
            path = ROOT / name
            if path.is_symlink() or not path.resolve().is_relative_to(ROOT):
                raise ValueError(f'Unexpected source path: {name}')
            (source / name).parent.mkdir(parents=True, exist_ok=True)
            copyfile(path, source / name)
        build_preview(work, source, kit / 'Fileply.exe')
        test_tools(work, kit)
        kit.rename(destination)
    print(f'Windows x64 preview tests ready in {destination}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 scripts/desktop-x64/prepare.py EMPTY_DIRECTORY')
    prepare(Path(sys.argv[1]).resolve())
