"""Build a local test APK with Google's bundletool and an ephemeral debug key."""
import argparse
import hashlib
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

SHA256 = "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("jar", type=Path, help="Official bundletool-all-1.18.3.jar")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new output path.")
    if hashlib.sha256(args.jar.read_bytes()).hexdigest() != SHA256:
        parser.error("Expected Google's bundletool-all-1.18.3.jar")
    if args.bundle.suffix.lower() != ".aab" or not args.bundle.is_file():
        parser.error("Expected an Android App Bundle.")
    with tempfile.TemporaryDirectory() as folder:
        tmp = Path(folder)
        key = tmp / "test.p12"
        result = tmp / "output.apks"
        # This throwaway key cannot sign an update or a production release.
        subprocess.run([
            "keytool", "-genkeypair", "-alias", "test", "-keystore", str(key),
            "-storetype", "PKCS12", "-storepass", "android", "-keypass", "android",
            "-dname", "CN=Local Android Test", "-keyalg", "RSA", "-validity", "30"
        ], check=True)
        subprocess.run([
            "java", "-jar", str(args.jar.resolve()), "build-apks", "--mode=universal",
            "--bundle=" + str(args.bundle.resolve()), "--output=" + str(result),
            "--ks=" + str(key), "--ks-key-alias=test", "--ks-pass=pass:android",
            "--key-pass=pass:android"
        ], check=True)
        with zipfile.ZipFile(result) as archive, archive.open("universal.apk") as src:
            with args.output.open("xb") as dst:
                shutil.copyfileobj(src, dst)
        print("Created test APK", args.output)


if __name__ == "__main__":
    main()
