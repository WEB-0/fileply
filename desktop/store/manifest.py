"""Generate a Store manifest and check the SDK's package against its inputs."""
import argparse
from pathlib import Path
import re
import struct
import xml.etree.ElementTree as ET
from zipfile import ZipFile


TEMPLATE = Path(__file__).with_name('AppxManifest.xml.in')
NS = {prefix: uri for _, (prefix, uri) in ET.iterparse(TEMPLATE, events=['start-ns'])}
TEST_ID = ('Fileply.PackageTest', 'CN=Fileply.PackageTest', 'Fileply Package Test', 'Fileply Test')
LOGOS = {'Assets/StoreLogo.png': 50, 'Assets/Square44x44Logo.png': 44, 'Assets/Square150x150Logo.png': 150}
PAYLOAD = {'AppxManifest.xml', 'Fileply.exe', *LOGOS}
METADATA = {'[Content_Types].xml', 'AppxBlockMap.xml'}


def manifest(name, publisher, publisher_display, display, version, *, test=False):
    if test:
        if any((name, publisher, publisher_display, display)):
            raise ValueError('Do not mix a test build with a Partner Center identity')
        name, publisher, publisher_display, display = TEST_ID
    elif any(s.casefold() == t.casefold() for s, t in zip((name, publisher, publisher_display, display), TEST_ID)):
        raise ValueError('Test identity cannot be used for a Store build')
    if not re.fullmatch(r'[A-Za-z0-9.-]{3,50}', name):
        raise ValueError('Invalid Partner Center Package/Identity/Name')
    if not publisher.startswith('CN=') or not publisher[3:].strip() or len(publisher) > 8192:
        raise ValueError('Use Package/Identity/Publisher from Partner Center')
    # MakeAppx also validates X.500 syntax. Keep the exact publisher string.
    for field in (publisher, publisher_display, display):
        if not field or field.strip() != field or not field.isprintable():
            raise ValueError('Missing or invalid package identity field')
    if any(len(s) > 256 or '|' in s or s.lower() == 'all' for s in (publisher_display, display)):
        raise ValueError('Invalid display name')
    # Partner Center reserves revision (the last component).
    if not re.fullmatch(r'[1-9][0-9]{0,4}(?:\.(?:0|[1-9][0-9]{0,4})){2}\.0', version) or \
            any(int(part) > 65535 for part in version.split('.')):
        raise ValueError('Expected a Store version of the form Major.Minor.Build.0')

    for prefix, uri in NS.items():
        ET.register_namespace(prefix, uri)
    package = ET.parse(TEMPLATE).getroot()
    package.find('Identity', NS).attrib.update(Name=name, Publisher=publisher, Version=version)
    package.find('Properties/DisplayName', NS).text = display
    package.find('Properties/PublisherDisplayName', NS).text = publisher_display
    package.find('Applications/Application/uap:VisualElements', NS).set('DisplayName', display)
    return ET.tostring(package, encoding='utf-8', xml_declaration=True)


def verify(package, stage, extracted):
    """Inspect only the fresh, locally built, unsigned MSIX and its unpacked files."""
    with ZipFile(package) as archive:
        names = [name.replace('\\', '/') for name in archive.namelist()]
        if len(names) != len(set(names)) or set(names) != PAYLOAD | METADATA:
            raise ValueError(f'Unexpected package paths: {names}')
        for entry, name in zip(archive.infolist(), names):
            if name in METADATA:
                continue
            data = (stage / name).read_bytes()
            if not data or len(data) != entry.file_size or archive.read(entry) != data \
                    or (extracted / name).read_bytes() != data:
                raise ValueError(f'Package round trip failed for {name}')
            if name in LOGOS:
                size = LOGOS[name]
                if not data.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' + struct.pack('>II', size, size)):
                    raise ValueError(f'Expected a {size}-pixel PNG for {name}')
            if name == 'Fileply.exe' and not data.startswith(b'MZ'):
                raise ValueError('Missing Fileply executable')
    print('MSIX content, manifest, icons and unpacked files match the Store build.')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(required=True, dest='action')
    create = commands.add_parser('create')
    create.add_argument('destination', type=Path)
    create.add_argument('--name', default='')
    create.add_argument('--publisher', default='')
    create.add_argument('--publisher-display', default='')
    create.add_argument('--display', default='')
    create.add_argument('--version', required=True)
    create.add_argument('--test', action='store_true')
    check = commands.add_parser('verify')
    for key in ('package', 'stage', 'extracted'):
        check.add_argument(key, type=Path)
    args = cli.parse_args()
    if args.action == 'create':
        args.destination.write_bytes(manifest(args.name, args.publisher, args.publisher_display, args.display,
                                              args.version, test=args.test))
    else:
        verify(args.package, args.stage, args.extracted)
