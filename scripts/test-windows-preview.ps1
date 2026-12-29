# Run from an isolated Windows session with Edge, WebView2, Python and Node.
# With no -Exe, build a fresh candidate using the installed Visual Studio .NET Framework compiler.
[CmdletBinding()]
param([string] $Exe)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows is required for the Explorer and WebView2 tests.' }
# Resolve paths against the caller's directory, before entering the project.
if ($Exe) { $Exe = (Resolve-Path -LiteralPath $Exe).Path }
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (!$Exe) {
        $vswhere = Join-Path $([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
        $compiler = & $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild\Current\Bin\Roslyn\csc.exe' |
            Select-Object -First 1
        if (!$compiler) { throw 'Roslyn C# compiler not found' }
        & ./desktop/windows/build.ps1 -Preview -Compiler $compiler
        $Exe = (Resolve-Path -LiteralPath 'desktop/build/preview/Fileply.exe').Path
    }
    Get-FileHash -LiteralPath $Exe -Algorithm SHA256
    foreach ($check in '--self-test', '--windows-test') {
        $process = Start-Process -FilePath $Exe -ArgumentList $check -PassThru -Wait -NoNewWindow
        if ($process.ExitCode -ne 0) { throw "$check returned $($process.ExitCode)" }
        Write-Output "$check passed"
    }
    & node tests/windows-preview.cjs $Exe msedge
    if ($LASTEXITCODE -ne 0) { throw 'Embedded workspace tests failed' }
} finally { Pop-Location }
