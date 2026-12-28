# Release-only integration check in a disposable Windows CI directory.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:GITHUB_REF -ne 'refs/heads/codex/fileply-upgrade-check-222') { throw 'CI only' }
$folder = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N')))).FullName
$target = Join-Path $folder 'Fileply.exe'
$before = '601c3efbfa73e4cfcf95d339116031584f9505a3953d8869381e04537c3ce65b'
$after = '1b042c51f967fb03be4761090c8d631e29427daec8792bc38985adde906034b6'
Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/WEB-0/fileply/f25e2fda88e9ca967b56f2ee72dd377b38daa3ff/downloads/Fileply.exe' -OutFile $target
if ((Get-FileHash $target).Hash -ne $before) { throw 'Previous release mismatch' }
$receipt = (Resolve-Path 'app-updates/v1/windows.txt').Path
$next = (Resolve-Path 'downloads/Fileply.exe').Path
if ((Get-FileHash $next).Hash -ne $after) { throw 'New release mismatch' }
$p = Start-Process $target -ArgumentList '--verify-app-update app-updates/v1/windows.txt downloads/Fileply.exe 221' -Wait -PassThru -NoNewWindow
if ($p.ExitCode -ne 0) { throw 'Old release refused signed update' }
Write-Host '221 accepted signed update 222'
# Run the original installer on the fixture without starting a long-running tray process.
$old = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($target))
$releaseClass = $old.GetType('Fileply.AppRelease', $true)
$release = $releaseClass.GetMethod('Read', [System.Reflection.BindingFlags]'Static,NonPublic').Invoke($null, @($receipt))
$bytes = [IO.File]::ReadAllBytes($next)
$releaseClass.GetMethod('VerifyImage', [System.Reflection.BindingFlags]'Instance,NonPublic').Invoke($release, (, $bytes))
$installArgs = New-Object 'System.Object[]' 4
$installArgs[0] = $target
$installArgs[1] = $before
$installArgs[2] = $release
$installArgs[3] = $bytes
$old.GetType('Fileply.AppInstaller',$true).GetMethod('Install', [System.Reflection.BindingFlags]'Static,NonPublic').Invoke($null,$installArgs)
if ((Get-FileHash $target).Hash -ne $after) { throw 'In-place installation mismatch' }
Write-Host '221 installer applied 222 at the same file path'
$p = Start-Process $target -ArgumentList '--windows-test' -Wait -PassThru -NoNewWindow
if ($p.ExitCode -ne 0) { throw "Updated shortcut or HOX and ODT launch failed: $($p.ExitCode)" }
Write-Host 'Updated EXE registered shortcut and opened HOX, ODT and TXT in WebView2 in order'
