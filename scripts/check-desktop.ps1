# One-off Windows builder. The Pages workflow only publishes artifacts on main.
$ErrorActionPreference='Stop'
if ($env:GITHUB_REPOSITORY -ne 'WEB-0/fileply' -or $env:GITHUB_REF -ne 'refs/heads/ci/fileply-241-build' -or $env:RUNNER_OS -ne 'Windows') { throw 'Unexpected build environment' }
$vswhere=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
$csc=& $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild\Current\Bin\Roslyn\csc.exe' | Select-Object -First 1
if (!$csc) { throw 'Roslyn unavailable' }
$work=Join-Path $env:RUNNER_TEMP ('winbuild-'+[guid]::NewGuid().ToString('N'))
$source=Join-Path $work 'source'
$exe=Join-Path $work 'Fileply.exe'
New-Item -ItemType Directory -Path $source | Out-Null
git -c core.autocrlf=false archive --format=zip -o "$work/src.zip" HEAD
if ($LASTEXITCODE) {throw 'git archive failed'}
py -3 -m zipfile -e "$work/src.zip" $source
if ($LASTEXITCODE) {throw 'extract source failed'}
Push-Location $source
try {
    & ./desktop/windows/build.ps1 -Compiler $csc -Output $exe
    $version=[Reflection.AssemblyName]::GetAssemblyName($exe).Version.ToString()
    if ($version -ne '2.4.1.0') {throw "Unexpected assembly $version"}
    Write-Output "VERSION $version"
    foreach ($option in '--self-test','--app-health 241','--windows-test') {
        $p=Start-Process -FilePath $exe -ArgumentList $option -NoNewWindow -Wait -PassThru
        if ($p.ExitCode -ne 0) {throw "$option exit $($p.ExitCode)"}
        Write-Output "$option passed"
    }
    $sum=(Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash.ToLowerInvariant()
    if ((Get-Content -LiteralPath "$exe.sha256") -ne "$sum  Fileply.exe") {throw 'Checksum mismatch'}
    Write-Output "WINDOWS_RELEASE $sum  Fileply.exe"
    & py -3 ./scripts/release-patch.py $exe
    if ($LASTEXITCODE) {throw 'Failed to export build delta'}
} finally { Pop-Location }
