[CmdletBinding()]
param(
    [string] $Output = (Join-Path $PSScriptRoot '..\build\windows\Fileply.exe'),
    [string] $Compiler = 'csc.exe',
    [switch] $Store,
    [switch] $Preview,
    [switch] $PreviewX64
)
$ErrorActionPreference = 'Stop'
$version = '1.0.2903.40'
$hash = 'ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74'
$work = Join-Path ([IO.Path]::GetTempPath()) ("Fileply-" + [guid]::NewGuid().ToString('N'))
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ($Store -and $Preview) { throw 'Choose Store or Preview, not both.' }
if ($PreviewX64 -and !$Preview) { throw '-PreviewX64 is limited to preview builds.' }
$platform = if ($PreviewX64) { 'x64' } else { 'anycpu' }
if ($Preview -and !$PSBoundParameters.ContainsKey('Output')) {
    $Output = Join-Path $PSScriptRoot '..\build\preview\Fileply.exe'
}
if ($Store -and !$PSBoundParameters.ContainsKey('Output')) {
    $Output = Join-Path $PSScriptRoot '..\build\store\Fileply.exe'
}
$Output = [IO.Path]::GetFullPath($Output)
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $sdkZip = Join-Path $work 'WebView2.zip'
    $sdk = Join-Path $work 'WebView2'
    $site = Join-Path $work 'Fileply.Site.zip'
    $exe = Join-Path $work 'Fileply.exe'
    $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $sdkZip
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $sdkZip).Hash -ne $hash) { throw 'Unexpected WebView2 SDK package' }
    Expand-Archive -LiteralPath $sdkZip -DestinationPath $sdk
    & py -3 (Join-Path $root 'scripts\desktop-site.py') $site
    if ($LASTEXITCODE -ne 0) { throw 'Website packaging failed' }

    $flags = @('/nologo','/target:winexe',"/platform:$platform",'/optimize+','/langversion:7.2',
        '/deterministic+','/codepage:65001',"/out:$exe","/win32icon:$PSScriptRoot\Fileply.ico",
        '/r:System.dll','/r:System.Core.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
        '/r:System.Net.Http.dll','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll',
        "/resource:$root\desktop\updates\public.xml,Fileply.Public.xml",
        "/resource:$site,Fileply.Site.zip", "/resource:$sdk\LICENSE.txt,WebView2.LICENSE.txt",
        "/resource:$sdk\NOTICE.txt,WebView2.NOTICE.txt")
    # Never ship the portable installer, publisher key, or registry-based
    # startup and Explorer registrations in an MSIX. Both flavors autoupdate
    # the isolated WebView workspace using its separate public key.
    if ($Preview) { $flags += '/define:FILEPLY_PREVIEW' }
    if ($Store) {
        $flags += '/define:FILEPLY_STORE'
    } else {
        $flags += "/resource:$root\desktop\updates\native.xml,Fileply.Native.xml"
    }
    foreach ($part in @('Core','WinForms')) {
        $dll = "Microsoft.Web.WebView2.$part.dll"
        $flags += "/r:$sdk\lib\net462\$dll"
        $flags += "/resource:$sdk\lib\net462\$dll,$dll"
    }
    foreach ($arch in @('x64','x86','arm64')) {
        $flags += "/resource:$sdk\runtimes\win-$arch\native\WebView2Loader.dll,Fileply.Loader.$arch.dll"
    }
    $portableOnly = @('AppInstaller.cs', 'AppUpdate.cs', 'Integration.cs')
    $sources = @(Get-ChildItem -Path "$PSScriptRoot\*.cs" -File |
        Where-Object { !$Store -or $_.Name -notin $portableOnly } |
        Sort-Object Name | ForEach-Object { $_.FullName })
    & $Compiler @flags @sources
    if ($LASTEXITCODE -ne 0) { throw 'Compiler failed' }
    $check = if ($Store) { '--store-test' } else { '--self-test' }
    $test = Start-Process -FilePath $exe -ArgumentList $check -PassThru -Wait
    if ($test.ExitCode -ne 0) { throw "Fileply self-test failed ($($test.ExitCode))" }
    New-Item -ItemType Directory -Force -Path ([IO.Path]::GetDirectoryName($Output)) | Out-Null
    Copy-Item -LiteralPath $exe -Destination $Output
    $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $Output).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$Output.sha256" -Encoding Ascii -Value "$digest  $([IO.Path]::GetFileName($Output))"
    Write-Output "$digest  $Output"
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force
}
