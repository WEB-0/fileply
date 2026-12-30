# Temporary diagnostic for a disposable CI machine. Never run this on a personal PC.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'CI only' }
$base = 'C:\fp-probe'; $out = "$base\out"
New-Item -ItemType Directory -Force $out, "$base\pkg\Assets", "$base\tmp" | Out-Null
icacls $base /grant '*S-1-5-32-545:(OI)(CI)M' | Out-Null
$os = Get-CimInstance Win32_OperatingSystem
Write-Output "OS $($os.Caption) $($os.BuildNumber) $($os.OSArchitecture)"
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

Write-Output '=== 1. admin account folder owners'
& "$base\Probe.exe" owners "$out\owners-admin.txt" | Out-Null; Show 'owners-admin.txt'
Write-Output '=== 2. fresh standard user, real profile, portable build'
Write-Output "exit $(Invoke-User "$base\Probe.exe" "cycle $out\cycle.txt" 120)"; Show 'cycle.txt'
Write-Output '=== 3. shipped Fileply.exe as a standard user'
Set-Content "$base\wt.cmd" "@echo off`r`nset RUNNER_TEMP=$base\tmp`r`nstart `"`" /wait $base\Fileply.exe %*`r`nexit /b %ERRORLEVEL%" -Encoding ascii
Write-Output "--self-test exit $(Invoke-User "$env:SystemRoot\System32\cmd.exe" "/c $base\wt.cmd --self-test" 120)"
Write-Output "--windows-test exit $(Invoke-User "$env:SystemRoot\System32\cmd.exe" "/c $base\wt.cmd --windows-test" 180)"
Write-Output '=== 4. cleanup windows as a standard user'
Write-Output "exit $(Invoke-User "$base\Probe.exe" "windows $out\windows.txt $out" 320)"; Show 'windows.txt'

Write-Output '=== 5. Store build inside an MSIX package'
reg add HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock /v AllowDevelopmentWithoutDevLicense /t REG_DWORD /d 1 /f | Out-Null
& py -3 desktop\store\manifest.py create "$base\pkg\AppxManifest.xml" --version=2.4.0.0 --test
(Get-Content "$base\pkg\AppxManifest.xml" -Raw).Replace('ProcessorArchitecture="neutral"', 'ProcessorArchitecture="neutral"') | Set-Content "$base\pkg\AppxManifest.xml" -Encoding utf8
foreach ($n in 'StoreLogo','Square44x44Logo','Square150x150Logo') { Copy-Item assets\icon-192.png "$base\pkg\Assets\$n.png" }
Set-Content "$base\pkg.ps1" -Encoding utf8 @"
`$ErrorActionPreference = 'Stop'
try {
  Add-AppxPackage -Register '$base\pkg\AppxManifest.xml'
  `$p = Get-AppxPackage Fileply.PackageTest
  Invoke-CommandInDesktopPackage -PackageFamilyName `$p.PackageFamilyName -AppId Fileply -Command '$base\pkg\Fileply.exe' -Args "`$(`$args[0]) $out\`$(`$args[1])"
  for (`$i = 0; `$i -lt 60; `$i++) { Start-Sleep 1; if ((Test-Path "$out\`$(`$args[1])") -and ((Get-Content "$out\`$(`$args[1])" -ErrorAction SilentlyContinue) -contains 'done')) { break } }
} catch { Set-Content "$out\`$(`$args[1]).error.txt" (`$_ | Out-String) }
"@
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
Write-Output "standard user exit $(Invoke-User $ps "-NoProfile -ExecutionPolicy Bypass -File $base\pkg.ps1 cycle store-user.txt" 150)"
Show 'store-user.txt'; if (Test-Path "$out\store-user.txt.error.txt") { Show 'store-user.txt.error.txt' }
& $ps -NoProfile -ExecutionPolicy Bypass -File "$base\pkg.ps1" bypass store-admin.txt
Write-Output 'admin account, elevation check bypassed'
Show 'store-admin.txt'; if (Test-Path "$out\store-admin.txt.error.txt") { Show 'store-admin.txt.error.txt' }
exit 0
