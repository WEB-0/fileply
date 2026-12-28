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
