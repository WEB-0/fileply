$ErrorActionPreference='Stop'
if ($env:GITHUB_REF -ne 'refs/heads/ci/fileply-241-tray') { throw 'Verification branch only' }
& ./scripts/verify-tray.ps1
