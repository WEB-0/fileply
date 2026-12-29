"""Watch the guest's local serial test output. No network control channel."""
import base64
import io
import json
import os
import re
import subprocess
import time
from zipfile import ZipFile


def summary(path, passed):
    if not path.exists() or not (1 <= path.stat().st_size <= 400000):
        raise RuntimeError('No complete guest report')
    raw = base64.b64decode(path.read_bytes().strip(), validate=True)
    with ZipFile(io.BytesIO(raw)) as archive:
        if sum(i.file_size for i in archive.infolist()) > 4 * 1024**2:
            raise ValueError('Unexpected report size')
        metadata = json.loads(archive.read('result.json').decode('utf-8-sig'))
        for tag in ('edition','build','arch','interactive','fileply','sha256','edge','webview2','result','failure'):
            val = str(metadata.get(tag, ''))
            if re.fullmatch(r'[a-zA-Z0-9. -]{1,80}', val):
                print(tag, val)
        if not passed or metadata['result'] != 'PASS':
            for file in ('edge.log', 'unit.log', 'windows-test.log', 'self-test.log'):
                if file not in archive.namelist():
                    continue
                log = archive.read(file).decode('utf-8-sig', 'replace')
                for line in log.splitlines():
                    if re.match(r'^(AssertionError|Error:|.*TimeoutError|[\w-]+ Failed|Exit |not ok |Fileply smoke|.*tests[\\/][\w-]+.cjs:\d+)', line):
                        print('Check:', re.sub(r'https?://\S+', '<url>', line)[:170])
            raise RuntimeError('Windows tests did not pass')
        if (not metadata['interactive'] or metadata['arch'] != 'x64' or
                metadata['build'] < 22000 or metadata['edition'] != 'EnterpriseEval'):
            raise ValueError('Unexpected desktop')
        checks = {c['name']:c['exitCode'] for c in metadata['checks']}
        if checks != dict.fromkeys(('self-test','windows-test','edge','unit'), 0):
            raise ValueError('Incomplete application checks')
        table = archive.read('edge.md').decode('utf-8-sig')
        suites = re.findall(r'^\| ([a-z-]+) \| Passed \|', table, re.M)
        if len(set(suites)) != 20:
            raise ValueError('Incomplete Edge suite')
        edge = archive.read('edge.log').decode('utf-8-sig')
        unit = archive.read('unit.log').decode('utf-8-sig')
        for line in edge.splitlines():
            if line.startswith(('Korean filenames', '14 HWP/HWPX', 'FCStd, STEP', 'Photo report layout',
                                'GIF playback', 'Tool metadata', 'Distance, source units', 'Embedded workspace checks')):
                print('Evidence:', line[:184])
        print('Edge:', ', '.join(suites))
        print('Conversion checks:', len(re.findall('^✓ ', edge, re.M)))
        for item in ('tests','pass','fail','skipped','cancelled'):
            print('Unit', item, re.search(r'^[#ℹ] '+item+r' (\d+)',unit,re.M)[1])
        if 'SKIP WebRTC' in edge or 'Native WebRTC text and file received.' not in edge:
            raise ValueError('Native WebRTC transfer not confirmed')
        with open(os.environ.get('GITHUB_STEP_SUMMARY',os.devnull), 'a') as out:
            out.write('Windows 11 Enterprise Evaluation x64 deployment test, build '+str(metadata['build'])+'\n\n')
            out.write('EXE self-test and WebView2 passed.\n\n')
            for name in suites:
                out.write('- '+name+' passed\n')


def screen(stream, qmp, folder):
    # Only for the pre-login Windows installation process, which receives no credentials.
    picture = folder / 'setup.ppm'
    qmp(stream,'screendump',filename=str(picture))
    scan = subprocess.run(['tesseract',str(picture),'stdout','-l','kor+eng','--psm','11'],
                          timeout=25, capture_output=True, text=True)
    print('Setup screen:', ' '.join(scan.stdout.split())[:260])


def observe(folder, vm, stream, qmp):
    start = time.monotonic()
    progress = folder/'progress.log'
    last, pos, started = 0, 0, False
    unchanged = 0
    prior = -1
    while vm.poll() is None:
        elapsed = int(time.monotonic() - start)
        if elapsed < 13:
            # The official boot DVD asks for a key before launching Setup.
            qmp(stream, 'send-key', keys=[dict(type='qcode',data='spc')])
        if elapsed > 85*60 or (not started and elapsed > 25*60):
            raise TimeoutError('Guest timed out')
        lines = progress.read_text('ascii','ignore') if progress.exists() else ''
        while '\n' in lines[pos:]:
            at = lines.index('\n', pos)
            line = lines[pos:at].strip()
            pos = at+1
            if line.startswith('Fileply '):
                started = True
                print('Guest:', line[:150])
            if line in ('FILEPLY_RESULT PASS','FILEPLY_RESULT FAIL'):
                time.sleep(3)
                summary(folder/'report.log',line.endswith('PASS'))
                return
        if not started and elapsed >= last+45:
            last = elapsed
            stats = qmp(stream,'query-blockstats')
            written = next(d['stats']['wr_bytes'] for d in stats if d.get('device') == 'osdisk')
            print('Setup at',elapsed,'seconds, MB written',written//1000000)
            # An optional status snapshot must never take down the installer.
            try:
                screen(stream, qmp, folder)
            except (OSError, subprocess.SubprocessError, UnicodeError, RuntimeError) as err:
                print('Setup screen unavailable:', type(err).__name__)
            unchanged = unchanged+1 if prior == written else 0
            if unchanged >= 5:
                raise RuntimeError('Windows setup stopped writing to the virtual disk')
            prior = written
        time.sleep(0.6 if elapsed < 14 else 2)
    raise RuntimeError('Guest ended without test results')
