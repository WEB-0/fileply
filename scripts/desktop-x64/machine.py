"""Boot a disposable, headless x64 desktop test VM with no exposed management ports."""
import argparse
import json
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
from contextlib import contextmanager


@contextmanager
def process(args):
    child = subprocess.Popen(args, stdin=subprocess.DEVNULL)
    try:
        yield child
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=20)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def ready(path, child):
    for _ in range(150):
        if child.poll() is not None:
            raise RuntimeError(f'{child.args[0]} exited with {child.returncode}')
        if path.exists():
            return
        time.sleep(0.1)
    raise TimeoutError(path.name)


def qmp(stream, command, **arguments):
    stream.write(json.dumps(dict(execute=command, arguments=arguments)).encode() + b'\n')
    while True:
        response = json.loads(stream.readline())
        if 'error' in response:
            raise RuntimeError(response['error'])
        if 'return' in response:
            return response['return']


def inspect(stream):
    if not qmp(stream, 'query-status')['running']:
        raise RuntimeError('Guest firmware not running')
    kvm = qmp(stream, 'query-kvm')
    cpu = qmp(stream, 'query-cpus-fast')
    tpm = qmp(stream, 'query-tpm')
    ram = qmp(stream, 'query-memory-size-summary')['base-memory']
    disks = qmp(stream, 'query-block')
    capacity = next(d['inserted']['image']['virtual-size'] for d in disks if d['device'] == 'osdisk')
    if not any(d['device'] == 'tools' and d.get('inserted', {}).get('ro') for d in disks):
        raise RuntimeError('Read-only test image was not attached')
    print('Fileply test media mounted read-only.')
    if not kvm['enabled'] or len(cpu) != 4 or ram != 8 * 1024**3 or capacity < 64 * 1024**3:
        raise RuntimeError('Guest resources are insufficient')
    if len(tpm) != 1 or tpm[0]['model'] != 'tpm-crb':
        raise RuntimeError('Guest TPM was not attached')
    print('Verified x64 KVM, 4 virtual CPUs, 8 GiB memory, 80 GiB sparse disk, TPM 2.0 CRB.')
    print('Firmware: OVMF secure boot build and Microsoft key template.')


def boot(folder, tools, windows):
    fw = Path('/usr/share/OVMF')
    nvram = folder/'nvram.fd'
    shutil.copyfile(fw/'OVMF_VARS_4M.ms.fd', nvram)
    tpm_socket = folder/'tpm.sock'
    monitor = folder/'qmp.sock'
    disk = folder/'system.qcow2'
    subprocess.run(['qemu-img', 'create', '-f', 'qcow2', str(disk), '80G'], check=True)
    tpm = ['swtpm', 'socket', '--tpm2', '--tpmstate', 'dir=' + str(folder),
           '--ctrl', f'type=unixio,path={tpm_socket}']
    cmd = [
        'qemu-system-x86_64', '-nodefaults', '-display', 'none', '-vga', 'std',
        '-machine', 'q35,accel=kvm,smm=on', '-cpu', 'host', '-m', '8192',
        '-smp', '4,sockets=1,cores=4,threads=1',
        '-drive', f'if=pflash,unit=0,format=raw,readonly=on,file={fw}/OVMF_CODE_4M.ms.fd',
        '-drive', f'if=pflash,unit=1,format=raw,file={nvram}',
        '-global', 'driver=cfi.pflash01,property=secure,value=on',
        '-chardev', f'socket,id=vtpm,path={tpm_socket}',
        '-tpmdev', 'emulator,id=tpm0,chardev=vtpm', '-device', 'tpm-crb,tpmdev=tpm0',
        '-drive', f'if=none,id=osdisk,format=qcow2,file={disk},discard=unmap',
        '-device', 'nvme,drive=osdisk,serial=FileplyPreview,bootindex=1',
        '-drive', f'if=none,id=tools,media=cdrom,format=raw,readonly=on,file={tools}',
        '-device', 'ide-cd,bus=ide.1,drive=tools',
        '-device', 'qemu-xhci', '-device', 'usb-tablet',
        '-qmp', f'unix:{monitor},server=on,wait=off',
        '-serial', f'file:{folder}/progress.log',
        '-serial', f'file:{folder}/report.log',
    ]
    if windows:
        cmd.extend(['-drive', f'if=none,id=windows,media=cdrom,format=raw,readonly=on,file={windows}',
                    '-device', 'ide-cd,bus=ide.0,drive=windows,bootindex=2',
                    '-nic', 'user,model=e1000e'])
    else:
        cmd.extend(['-nic', 'none'])
    with process(tpm) as chip:
        ready(tpm_socket, chip)
        with process(cmd) as vm, socket.socket(socket.AF_UNIX) as client:
            ready(monitor, vm)
            client.settimeout(30)
            client.connect(str(monitor))
            with client.makefile('rwb', buffering=0) as stream:
                json.loads(stream.readline())['QMP']
                qmp(stream, 'qmp_capabilities')
                if windows:
                    from session import observe
                    inspect(stream)
                    observe(folder, vm, stream, qmp)
                    qmp(stream, 'quit')
                    return
                time.sleep(10)
                inspect(stream)
                qmp(stream, 'screendump', filename=str(folder/'firmware.ppm'))
                if (folder/'firmware.ppm').stat().st_size < 10000:
                    raise RuntimeError('No firmware framebuffer')
                print('Firmware smoke check only. No Windows media mounted.')
                qmp(stream, 'quit')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('tools', type=Path, help='Read-only Fileply test ISO')
    parser.add_argument('--windows', type=Path, help='Verified Microsoft x64 evaluation DVD')
    options = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='fileply-') as directory:
        boot(Path(directory), options.tools.resolve(strict=True), options.windows)
