# Run under PowerShell 7 on Windows with VS Build Tools, the Windows SDK and Python 3.
# Partner Center signs Store packages. This build never installs or trusts a certificate.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Output,
    [switch] $Test,
    [string] $IdentityName,
    [string] $Publisher,
    [string] $PublisherDisplayName,
    [string] $DisplayName,
    [string] $Version,
    [switch] $WindowsTest
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if ($Test) {
    if ($IdentityName -or $Publisher -or $PublisherDisplayName -or $DisplayName) {
        throw 'Do not provide a Store identity with -Test'
    }
    if (!$Version) { $Version = '2.2.2.0' }
} else {
    if (!$IdentityName -or !$Publisher -or !$PublisherDisplayName -or !$Version) {
        throw 'Store build requires -IdentityName, -Publisher, -PublisherDisplayName and -Version'
    }
    if (!$DisplayName) { $DisplayName = 'Fileply' }
}
$Output = [IO.Path]::GetFullPath($Output)
if ([IO.Path]::GetExtension($Output) -ne '.msix' -or (Test-Path -LiteralPath $Output) -or
    (Test-Path -LiteralPath "$Output.sha256")) { throw 'Use a new .msix output path' }

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$manifest = Join-Path $PSScriptRoot 'manifest.py'
$sdk = Join-Path $([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
$tool = Get-ChildItem -Path "$sdk\10.*\x64\makeappx.exe" -File |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$tool) { throw 'Windows SDK MakeAppx.exe not found' }
$makeAppx = $tool.FullName
$vswhere = Join-Path $([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
$compiler = & $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild\Current\Bin\Roslyn\csc.exe' |
    Select-Object -First 1
if (!$compiler -or !(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Roslyn C# compiler not found' }

function New-FileplyLogo([string] $Source, [string] $Path, [int] $Size) {
    $original = [Drawing.Image]::FromFile($Source)
    try {
        $image = [Drawing.Bitmap]::new($Size, $Size)
        try {
            $graphics = [Drawing.Graphics]::FromImage($image)
            try {
                $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                $graphics.DrawImage($original, 0, 0, $Size, $Size)
            } finally { $graphics.Dispose() }
            $image.Save($Path, [Drawing.Imaging.ImageFormat]::Png)
        } finally { $image.Dispose() }
    } finally { $original.Dispose() }
}

function Test-FileplyStore([string] $Arguments, [int] $ExpectedCode = 0) {
    $proc = Start-Process -FilePath "$extracted\Fileply.exe" -ArgumentList $Arguments -PassThru -Wait
    if ($proc.ExitCode -ne $ExpectedCode) { throw "$Arguments failed ($($proc.ExitCode); expected $ExpectedCode)" }
    Write-Output "Unpacked Fileply.exe $Arguments returned $ExpectedCode as expected"
}

$work = Join-Path ([IO.Path]::GetTempPath()) ("FileplyStore-" + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $work 'stage'
$package = Join-Path $work 'Fileply.msix'
$extracted = Join-Path $work 'unpacked'
New-Item -ItemType Directory -Path $work | Out-Null
try {
    New-Item -ItemType Directory -Path $stage | Out-Null
    New-Item -ItemType Directory -Path "$stage\Assets" | Out-Null
    $params = @('--version=' + $Version)
    if ($Test) {
        $params += '--test'
        Write-Warning 'TEST BUILD: fixture identity, not for Store submission or distribution.'
    } else {
        $params += @("--name=$IdentityName", "--publisher=$Publisher",
            "--publisher-display=$PublisherDisplayName", "--display=$DisplayName")
    }
    & py -3 $manifest create "$stage\AppxManifest.xml" @params
    if ($LASTEXITCODE -ne 0) { throw 'Invalid Store identity or version' }

    # Build from source. Never repackage the self-updating portable executable.
    & "$root\desktop\windows\build.ps1" -Store -Compiler $compiler -Output "$work\Fileply.exe"
    Copy-Item -LiteralPath "$work\Fileply.exe" -Destination "$stage\Fileply.exe"
    Add-Type -AssemblyName System.Drawing
    $icon = Join-Path $root 'assets\icon-512.png'
    New-FileplyLogo $icon "$stage\Assets\StoreLogo.png" 50
    New-FileplyLogo $icon "$stage\Assets\Square44x44Logo.png" 44
    New-FileplyLogo $icon "$stage\Assets\Square150x150Logo.png" 150

    # Keep the SDK's full semantic validation enabled for both operations.
    & $makeAppx pack /d $stage /p $package /no
    if ($LASTEXITCODE -ne 0) { throw 'MakeAppx pack failed' }
    & $makeAppx unpack /p $package /d $extracted /no
    if ($LASTEXITCODE -ne 0) { throw 'MakeAppx unpack failed' }
    & py -3 $manifest verify $package $stage $extracted
    if ($LASTEXITCODE -ne 0) { throw 'Package verification failed' }
    Test-FileplyStore '--store-test'
    Test-FileplyStore '--finish-app-update 1' 1
    if ($WindowsTest) {
        $updates = Join-Path $root 'desktop-updates\v1'
        if (Test-Path -LiteralPath "$updates\manifest.txt") {
            $sequence = (Get-Content -LiteralPath "$updates\manifest.txt")[1]
            if ($sequence -notmatch '^[1-9][0-9]+$') { throw 'Invalid workspace sequence' }
            $verify = '--verify-update "' + $updates + '"'
            Test-FileplyStore $verify
            Test-FileplyStore "$verify $sequence" 2
        }
        Test-FileplyStore '--windows-test'
    }
    New-Item -ItemType Directory -Force -Path ([IO.Path]::GetDirectoryName($Output)) | Out-Null
    [IO.File]::Copy($package, $Output, $false)
    $digest = (Get-FileHash -LiteralPath $Output -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$Output.sha256" -Encoding Ascii -Value "$digest  $([IO.Path]::GetFileName($Output))"
    Write-Output "$digest  $Output"
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force
}
