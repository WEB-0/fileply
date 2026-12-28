"""Sign offline or verify the two independent Fileply-App-v1 manifests.

Do not run 'sign' in GitHub Actions. It is reserved for the native publisher.
"""
import argparse
import base64
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_KEY = ROOT / 'desktop/updates/native.pem'
PIN = '5124d09901bd7f8a326b906b15e16e1f0a45d83a598028cce9def7950d50ecc6'
PLATFORMS = {'windows': 'Fileply.exe', 'mac': 'Fileply.dmg'}
MAX_SIZE = 64 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_asset(path, limit):
    require(path.resolve() == path and path.is_file() and 0 < path.stat().st_size <= limit,
            f'Unsafe or missing release file: {path}')
    data = path.read_bytes()
    require(0 < len(data) <= limit, 'Invalid release file length')
    return data


def header(platform, build, data):
    require(platform in PLATFORMS and 220 <= build < 2**31, 'Invalid platform or build')
    require(0 < len(data) <= MAX_SIZE, 'Invalid package size')
    digest = hashlib.sha256(data).hexdigest()
    return f'Fileply-App-v1\n{platform}\n{build}\n{len(data)}\n{digest}\n'.encode('ascii')


def verify(receipt, platform, data, public_key=PUBLIC_KEY):
    lines = receipt.split(b'\n')
    require(len(receipt) <= 1024 and len(lines) == 7 and lines[-1] == b'' and
            re.fullmatch(rb'[1-9][0-9]{0,9}', lines[2]) and
            re.fullmatch(rb'[A-Za-z0-9+/]{512}', lines[5]), 'Malformed app manifest')
    build = int(lines[2])
    message = header(platform, build, data)
    require(receipt == message + lines[5] + b'\n', 'Unexpected platform, digest, size or build')
    signature = base64.b64decode(lines[5], validate=True)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'signature'
        path.write_bytes(signature)
        subprocess.run(['openssl', 'dgst', '-sha256', '-verify', str(public_key),
                        '-signature', str(path)], input=message, check=True, stdout=subprocess.DEVNULL)
    return build


def release(root, build=None, key=None, target=None):
    require(target is None or (target in PLATFORMS and key is not None),
            'Specify a signing key and supported target for a platform release')
    require(hashlib.sha256(PUBLIC_KEY.read_bytes()).hexdigest() == PIN,
            'The built-in native verification key changed')
    feeds = root / 'app-updates/v1'
    if key:
        key = key.expanduser().resolve(strict=True)
        require(not key.is_relative_to(ROOT) and not key.is_relative_to(root) and
                key.is_file() and key.stat().st_mode & 0o077 == 0,
                'Use a private release key outside the repository')
        require(feeds.resolve() == feeds, 'Unexpected feed directory')
    generated = {}
    for platform, name in PLATFORMS.items():
        dest = feeds / (platform + '.txt')
        file = root / 'downloads' / name
        data = read_asset(file, MAX_SIZE)
        expected = f'{hashlib.sha256(data).hexdigest()}  {name}'
        require(read_asset(file.with_suffix(file.suffix + '.sha256'), 160).decode('ascii').rstrip('\r\n')
                == expected, f'Checksum mismatch for {name}')
        # Validate the untouched platform against its published receipt. Never
        # advance that release merely because another OS has a new build.
        if key and (target is None or platform == target):
            message = header(platform, build, data)
            if dest.exists():
                previous = read_asset(dest, 1024)
                last = int(previous.split(b'\n')[2])
                require(build > last or (build == last and previous.startswith(message)),
                        'Increase the build number before changing a released binary')
            signature = subprocess.check_output(['openssl', 'dgst', '-sha256', '-sign', str(key)],
                                                input=message)
            receipt = message + base64.b64encode(signature) + b'\n'
            generated[dest] = receipt
        else:
            receipt = read_asset(dest, 1024)
        sequence = verify(receipt, platform, data, PUBLIC_KEY)
        print(f'Verified {name} build {sequence} ({len(data)} bytes)')
    if generated:
        feeds.mkdir(parents=True, exist_ok=True)
        for dest, receipt in generated.items():
            with tempfile.NamedTemporaryFile(dir=feeds, delete=False) as stream:
                stream.write(receipt)
            Path(stream.name).replace(dest)
            dest.chmod(0o644)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT,
                        help='release tree containing downloads and app-updates/v1')
    parser.add_argument('--build', type=int)
    parser.add_argument('--sign', type=Path, help='private key file, only for reviewed native releases')
    parser.add_argument('--platform', choices=sorted(PLATFORMS),
                        help='sign this platform only and verify the other unchanged')
    args = parser.parse_args()
    if args.platform and not args.sign:
        parser.error('--platform only applies to signing')
    if bool(args.sign) != (args.build is not None):
        parser.error('--sign and --build must be provided together')
    release(args.root.resolve(strict=True), args.build, args.sign, args.platform)
