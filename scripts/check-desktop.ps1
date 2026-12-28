# Run only on an isolated Windows runner, with the exact EXE offered for download.
$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path 'downloads/Fileply.exe').Path
$expected = ((Get-Content downloads/Fileply.exe.sha256) -split ' ')[0]
if ((Get-FileHash $exe).Hash -ne $expected) { throw 'Checksum mismatch' }

function Test-Fileply([string]$Arguments, [int]$ExpectedCode = 0) {
    $p = Start-Process $exe -ArgumentList $Arguments -Wait -PassThru -NoNewWindow
    if ($p.ExitCode -ne $ExpectedCode) { throw "$Arguments returned $($p.ExitCode), expected $ExpectedCode" }
    Write-Output "$Arguments passed"
}
Test-Fileply '--self-test'
$native = 'app-updates/v1/windows.txt'
$build = (Get-Content -LiteralPath $native)[2]
if ($build -notmatch '^[1-9][0-9]{2,9}$') { throw 'Invalid app build' }
Test-Fileply "--verify-app-update $native downloads/Fileply.exe"
Test-Fileply "--verify-app-update $native downloads/Fileply.exe $build" 2
Test-Fileply '--verify-app-update app-updates/v1/mac.txt downloads/Fileply.exe' 3
Test-Fileply "--app-health $build"
$damaged = Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N') + '.bin')
$bytes = [IO.File]::ReadAllBytes($exe)
$bytes[-1] = $bytes[-1] -bxor 1
[IO.File]::WriteAllBytes($damaged, $bytes)
Test-Fileply ('--verify-app-update ' + $native + ' "' + $damaged + '"') 3
Test-Fileply "--test-app-update $native"
if ($env:GITHUB_REF -eq 'refs/heads/main' -or (Test-Path 'desktop-updates/v1/manifest.txt')) {
    Test-Fileply '--verify-update desktop-updates/v1'
    $sequence = (Get-Content desktop-updates/v1/manifest.txt)[1]
    if ($env:GITHUB_REF -eq 'refs/heads/main' -and $sequence -ne $env:GITHUB_RUN_ID) {
        throw 'Signed workspace belongs to another run'
    }
    Test-Fileply "--verify-update desktop-updates/v1 $sequence" 2
    $fixture = Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N'))
    Copy-Item -LiteralPath 'desktop-updates/v1' -Destination $fixture -Recurse
    [IO.File]::AppendAllText((Join-Path $fixture 'site.bin'), 'X')
    Test-Fileply ('--verify-update "' + $fixture + '"') 3
}
Test-Fileply '--windows-test'

# Exercise the separate Store build on the same isolated runner as the
# portable executable. Never install, publish or upload this test identity.
$testMsix = Join-Path $env:RUNNER_TEMP ("Fileply-Test-" + [guid]::NewGuid().ToString('N') + '.msix')
& ./desktop/store/package.ps1 -Test -Output $testMsix -WindowsTest
if (!(Test-Path -LiteralPath "$testMsix.sha256")) { throw 'Missing MSIX checksum' }
if ((Get-FileHash -LiteralPath $testMsix).Hash -ne ((Get-Content -LiteralPath "$testMsix.sha256") -split ' ')[0]) {
    throw 'MSIX checksum mismatch'
}

$check = Start-Process powershell.exe -ArgumentList '-NoProfile -NonInteractive -File ./scripts/check-upgrade-222.ps1' -PassThru -NoNewWindow
if (!$check.WaitForExit(60000)) {
    $check.Refresh()
    Write-Host "Unattended Windows check waiting for UI. Test process title: $($check.MainWindowTitle)"
    Get-Process -Name 'smartscreen','Fileply','explorer','rundll32' -ErrorAction SilentlyContinue | Select-Object Name,MainWindowTitle | Out-Host
    throw 'Interactive check did not complete in 60s. Leave all Windows dialogs untouched.'
}
if ($check.ExitCode -ne 0) { throw '221 to 222 integration test failed' }
