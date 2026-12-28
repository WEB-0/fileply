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
if ($env:GITHUB_REF -eq 'refs/heads/main') {
    Test-Fileply '--verify-update desktop-updates/v1'
    Test-Fileply "--verify-update desktop-updates/v1 $env:GITHUB_RUN_ID" 2
    [IO.File]::AppendAllText((Resolve-Path 'desktop-updates/v1/site.bin').Path, 'X')
    Test-Fileply '--verify-update desktop-updates/v1' 3
}
if ($env:GITHUB_REF -eq 'refs/heads/codex/verified-web-updates') {
    Test-Fileply '--windows-test'
}
