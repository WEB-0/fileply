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
function Invoke-User([string]$File, [string]$Arguments, [int]$Seconds, [string]$User = 'fpuser') {
    $start = [Diagnostics.ProcessStartInfo]::new($File, $Arguments)
    $start.UseShellExecute = $false; $start.LoadUserProfile = $true; $start.WorkingDirectory = $base
    $start.UserName = $User; $start.Domain = $env:COMPUTERNAME; $start.Password = $secret
    $p = [Diagnostics.Process]::Start($start)
    if (!$p.WaitForExit($Seconds * 1000)) { return 'timeout' }
    return $p.ExitCode
}
function Show([string]$Name) { if (Test-Path "$out\$Name") { Get-Content "$out\$Name" -Encoding utf8 | ForEach-Object { "  $_" } } else { "  (no $Name)" } }

Write-Output '=== A. administrator account with a UAC-filtered token'
New-LocalUser -Name fpadmin -Password $secret -PasswordNeverExpires | Out-Null
Add-LocalGroupMember -SID 'S-1-5-32-544' -Member fpadmin
Write-Output "EnableLUA $((Get-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System).EnableLUA)"
Write-Output "exit $(Invoke-User "$base\Probe.exe" "admin $out\admin.txt" 60 'fpadmin')"; Show 'admin.txt'

Write-Output '=== B. right-click filter in Explorer'
$dir = "$base\types"; New-Item -ItemType Directory -Force $dir | Out-Null
$new = [regex]::Match((Get-Content desktop\windows\Browser.cs -Raw), 'const string Extensions = "([^"]+)"').Groups[1].Value -split ' '
$old = '.pdf .hwp .zip' -split ' '
$files = @($new | ForEach-Object { "sample$_" }) + 'sample.exe','sample.ps1','sample.xyz'
$files | ForEach-Object { Set-Content "$dir\$_" 'x' }
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Classes\*\shell\Fileply.Probe')
$key.SetValue('', 'Fileply probe'); $command = $key.CreateSubKey('command'); $command.SetValue('', 'notepad.exe "%1"'); $command.Dispose()
foreach ($set in @(,$old), @(,$new)) {
    $list = $set[0]; $filter = ($list | ForEach-Object { 'System.FileExtension:="' + $_ + '"' }) -join ' OR '
    $key.SetValue('AppliesTo', $filter)
    $folder = (New-Object -ComObject Shell.Application).NameSpace($dir)
    $hit = @($files | Where-Object { @($folder.ParseName($_).Verbs() | Where-Object Name -eq 'Fileply probe').Count -gt 0 } | ForEach-Object { [IO.Path]::GetExtension($_) })
    Write-Output "types $($list.Count), filter $($filter.Length) characters, menu shown for $($hit.Count): missing [$(@($list | Where-Object { $_ -notin $hit }) -join ' ')] unexpected [$(@($hit | Where-Object { $_ -notin $list }) -join ' ')]"
}
$key.Dispose(); [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('Software\Classes\*\shell\Fileply.Probe')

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
    & "$base\Probe.exe" seed "$out\seed.txt" | Out-Null
    Invoke-CommandInDesktopPackage -PackageFamilyName $p.PackageFamilyName -AppId Fileply -Command "$base\pkg\Fileply.exe" -Args "hold $out\hold.txt"
    for ($i = 0; $i -lt 100 -and !((Get-Content "$out\hold.txt" -ErrorAction SilentlyContinue) -contains 'done'); $i++) { Start-Sleep -Milliseconds 200 }
    Look 'holding again, before removing the app'
    Start-Sleep 1; Remove-AppxPackage $p.PackageFullName
    Look 'removing the app'
    Say ("  package data folder exists: " + (Test-Path "$env:LOCALAPPDATA\Packages\$($p.PackageFamilyName)"))
} catch { Say ($_ | Out-String) }
'@
Write-Output "exit $(Invoke-User "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" "-NoProfile -ExecutionPolicy Bypass -File $base\pkg.ps1" 150)"
Show 'store.txt'; Show 'outside.txt'
exit 0
