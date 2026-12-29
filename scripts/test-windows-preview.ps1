# Run from an isolated Windows session with Edge, WebView2, Python and Node.
# With no -Exe, build a fresh candidate using the installed Visual Studio .NET Framework compiler.
[CmdletBinding()]
param([string] $Exe, [switch] $X64)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows is required for the Explorer and WebView2 tests.' }

# On Arm64 Windows, verify actual x64 executables independently of the host OS.
function Assert-X64Executable([string] $Path) {
    $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($Path))
    try {
        $reader.BaseStream.Position = 0x3c
        $reader.BaseStream.Position = $reader.ReadUInt32()
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {
            throw "Expected an x64 executable: $Path"
        }
        Write-Output "Verified x64 executable: $([IO.Path]::GetFileName($Path))"
    } finally { $reader.Dispose() }
}
# Resolve paths against the caller's directory, before entering the project.
if ($Exe) { $Exe = (Resolve-Path -LiteralPath $Exe).Path }
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (!$Exe) {
        $vswhere = Join-Path $([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
        $compiler = & $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild\Current\Bin\Roslyn\csc.exe' |
            Select-Object -First 1
        if (!$compiler) { throw 'Roslyn C# compiler not found' }
        & ./desktop/windows/build.ps1 -Preview -PreviewX64:$X64 -Compiler $compiler
        $Exe = (Resolve-Path -LiteralPath 'desktop/build/preview/Fileply.exe').Path
    }
    Get-FileHash -LiteralPath $Exe -Algorithm SHA256
    $browser = 'msedge'
    if ($X64) {
        Assert-X64Executable $Exe
        Assert-X64Executable (Get-Command node.exe).Source
        $chrome = & node -p "require('playwright-core').chromium.executablePath()"
        if ($LASTEXITCODE -ne 0) { throw 'Could not locate Playwright Chromium' }
        Assert-X64Executable $chrome
        $browser = 'chromium'
    }
    foreach ($check in '--self-test', '--windows-test') {
        $process = Start-Process -FilePath $Exe -ArgumentList $check -PassThru -Wait -NoNewWindow
        if ($process.ExitCode -ne 0) { throw "$check returned $($process.ExitCode)" }
        Write-Output "$check passed"
    }
    & node tests/windows-preview.cjs $Exe $browser
    if ($LASTEXITCODE -ne 0) { throw 'Embedded workspace tests failed' }
} finally { Pop-Location }
