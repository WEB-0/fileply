[CmdletBinding()]
param(
    [string] $Compiler = 'csc.exe',
    [switch] $Store,
    [switch] $RulesOnly
)
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot
$target = Join-Path ([IO.Path]::GetTempPath()) ("Fileply-Smoke-" + [guid]::NewGuid().ToString('N'))
$exe = Join-Path $target 'CleanupSmoke.exe'
New-Item -ItemType Directory -Path $target | Out-Null
try {
    $options = @('/nologo', '/langversion:7.2', '/target:exe', '/platform:anycpu', '/codepage:65001',
        '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', "/out:$exe")
    if ($Store) { $options += '/define:FILEPLY_STORE' }
    $sources = @(Get-ChildItem -Path "$src\Cleanup*.cs" -File | Sort-Object Name | ForEach-Object { $_.FullName })
    $sources += Join-Path $PSScriptRoot 'CleanupSmoke.cs'
    & $Compiler @options @sources
    if ($LASTEXITCODE -ne 0) { throw "C# compilation failed ($LASTEXITCODE)" }
    if ($RulesOnly) { & $exe --rules } else { & $exe }
    $result = $LASTEXITCODE
}
finally {
    if (Test-Path -LiteralPath $exe -PathType Leaf) { Remove-Item -LiteralPath $exe }
    [IO.Directory]::Delete($target, $false)
}
exit $result
