$ErrorActionPreference='Stop'
if ($env:GITHUB_REF -ne 'refs/heads/ci/fileply-upgrade-241') { throw 'Verification branch only' }
& ./scripts/verify-upgrade.ps1 -OldExe ./downloads/Fileply.exe -CurrentOnly
