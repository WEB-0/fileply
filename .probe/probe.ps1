# Temporary diagnostic for a disposable CI machine. Never run this on a personal PC.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'CI only' }
$base = 'C:\fp-probe'; $out = "$base\out"
New-Item -ItemType Directory -Force $out, "$base\pkg\Assets", "$base\tmp" | Out-Null
icacls $base /grant '*S-1-5-32-545:(OI)(CI)M' | Out-Null
$vswhere = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
$compiler = & $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild\Current\Bin\Roslyn\csc.exe' | Select-Object -First 1
$sources = @(Get-ChildItem 'desktop\windows\Cleanup*.cs' | ForEach-Object FullName) + (Resolve-Path '.probe\ProfileProbe.cs').Path
$flags = '/nologo','/langversion:7.2','/target:exe','/platform:anycpu','/codepage:65001','/r:System.dll','/r:System.Core.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll'
& $compiler @flags "/out:$base\Probe.exe" @sources; if ($LASTEXITCODE) { throw 'compile' }
& $compiler @flags /define:FILEPLY_STORE "/out:$base\pkg\Fileply.exe" @sources; if ($LASTEXITCODE) { throw 'compile store' }
Copy-Item downloads\Fileply.exe "$base\Fileply.exe"

$secret = ConvertTo-SecureString ('Fp1!' + [guid]::NewGuid().ToString('N')) -AsPlainText -Force
New-LocalUser -Name fpuser -Password $secret -PasswordNeverExpires | Out-Null
Add-LocalGroupMember -SID 'S-1-5-32-545' -Member fpuser
function Invoke-User([string]$File, [string]$Arguments, [int]$Seconds) {
    $start = [Diagnostics.ProcessStartInfo]::new($File, $Arguments)
    $start.UseShellExecute = $false; $start.LoadUserProfile = $true; $start.WorkingDirectory = $base
    $start.UserName = 'fpuser'; $start.Domain = $env:COMPUTERNAME; $start.Password = $secret
    $p = [Diagnostics.Process]::Start($start)
    if (!$p.WaitForExit($Seconds * 1000)) { return 'timeout' }
    return $p.ExitCode
}
function Show([string]$Name) { if (Test-Path "$out\$Name") { Get-Content "$out\$Name" -Encoding utf8 | ForEach-Object { "  $_" } } else { "  (no $Name)" } }

Write-Output '=== A. portable build, standard user: hold, erase two, restore three'
Write-Output "exit $(Invoke-User "$base\Probe.exe" "cycle $out\cycle.txt" 60)"; Show 'cycle.txt'

Write-Output '=== B. shipped Fileply.exe as a standard user'
Set-Content "$base\wt.cmd" "@echo off`r`nset RUNNER_TEMP=$base\tmp`r`n$base\Fileply.exe %* 2>$out\stderr.txt`r`nexit /b %ERRORLEVEL%" -Encoding ascii
foreach ($a in '--self-test', '--app-health 240', '--windows-test') {
    Write-Output "$a exit $(Invoke-User "$env:SystemRoot\System32\cmd.exe" "/c $base\wt.cmd $a" 120)"; Show 'stderr.txt'
}

Write-Output '=== C. Store build inside its MSIX container, checked from outside the package'
reg add HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock /v AllowDevelopmentWithoutDevLicense /t REG_DWORD /d 1 /f | Out-Null
& py -3 desktop\store\manifest.py create "$base\pkg\AppxManifest.xml" --version=2.4.0.0 --test
foreach ($n in 'StoreLogo','Square44x44Logo','Square150x150Logo') { Copy-Item assets\icon-192.png "$base\pkg\Assets\$n.png" }
Set-Content "$base\pkg.ps1" -Encoding utf8 @'
$ErrorActionPreference = 'Stop'
$base = 'C:\fp-probe'; $out = "$base\out"; $log = "$out\outside.txt"
function Say($t) { Add-Content $log $t -Encoding utf8 }
$real = "$env:LOCALAPPDATA\Temp\fileply-probe.tmp", "$env:LOCALAPPDATA\D3DSCache\probe.cache",
    "$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Cache\Cache_Data\f_abc123",
    "$env:APPDATA\Slack\Cache\Cache_Data\f_abc124", "$env:USERPROFILE\Downloads\demo.zip.crdownload"
function Look($title) {
    Say "OUTSIDE after $title"
    foreach ($f in $real) { Say ("  original {0}  {1}" -f $(if (Test-Path -LiteralPath $f) { 'present' } else { 'gone   ' }), $f) }
    Get-ChildItem "$env:LOCALAPPDATA\Packages\$($p.PackageFamilyName)" -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match 'probe|f_abc|demo' } | ForEach-Object { Say "  in package folder  $($_.FullName)" }
}
function Step($name) {
    for ($i = 0; $i -lt 300 -and !(Test-Path "$out\$name.ready"); $i++) { Start-Sleep -Milliseconds 100 }
    Look $name; Set-Content "$out\$name.go" ''
}
try {
    Add-AppxPackage -Register "$base\pkg\AppxManifest.xml"
    $p = Get-AppxPackage Fileply.PackageTest
    & "$base\Probe.exe" seed "$out\seed.txt" | Out-Null
    Look 'seed'
    Invoke-CommandInDesktopPackage -PackageFamilyName $p.PackageFamilyName -AppId Fileply -Command "$base\pkg\Fileply.exe" -Args "store $out\store.txt $out"
    Step 'held'; Step 'restored'
    for ($i = 0; $i -lt 100 -and !((Get-Content "$out\store.txt" -ErrorAction SilentlyContinue) -contains 'done'); $i++) { Start-Sleep -Milliseconds 200 }
} catch { Say ($_ | Out-String) }
'@
Write-Output "exit $(Invoke-User "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" "-NoProfile -ExecutionPolicy Bypass -File $base\pkg.ps1" 150)"
Show 'store.txt'; Show 'outside.txt'
exit 0
