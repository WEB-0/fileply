# Temporary diagnostic for a disposable CI machine. Never run this on a personal PC.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'CI only' }
New-Item -ItemType Directory -Force 'C:\fp-probe\out' | Out-Null
$vswhere = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
$compiler = & $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild\Current\Bin\Roslyn\csc.exe' | Select-Object -First 1
$exe = 'C:\fp-probe\build\Fileply.exe'
& ./desktop/windows/build.ps1 -Compiler $compiler -Output $exe
function Run([string]$Arguments) { (Start-Process $exe -ArgumentList $Arguments -Wait -PassThru -NoNewWindow).ExitCode }
Write-Output "portable build from source: --self-test $(Run '--self-test'), --app-health $(Run '--app-health 240'), --windows-test $(Run '--windows-test')"

Write-Output 'in-place upgrade keeps the right-click command and refreshes its file types'
$root = [Microsoft.Win32.Registry]::CurrentUser; $verb = 'Software\Classes\*\shell\Fileply.KR.Desktop'
function Filter { $k = $root.OpenSubKey($verb); if ($k) { $v = $k.GetValue('AppliesTo'); $k.Dispose(); $v } }
function Start-Tray {
    $p = Start-Process $exe -ArgumentList '--tray' -PassThru
    for ($i = 0; $i -lt 60 -and (Filter) -eq $script:before; $i++) { Start-Sleep -Milliseconds 250 }
    Start-Sleep 1; "running $(!$p.HasExited)"; Stop-Process -Id $p.Id -Force; $p.WaitForExit()
}
$before = 'System.FileExtension:=".pdf"'
foreach ($command in "`"$exe`" `"%1`"", '"C:\Other\Fileply.exe" "%1"') {
    $k = $root.CreateSubKey($verb); $k.SetValue('AppliesTo', $before)
    $c = $k.CreateSubKey('command'); $c.SetValue('', $command); $c.Dispose(); $k.Dispose()
    $state = Start-Tray
    Write-Output "  command $command : $state, types before 1, after $(((Filter) -split ' OR ').Count)"
    $root.DeleteSubKeyTree($verb)
}
$state = Start-Tray
Write-Output "  menu never enabled: $state, key created $($null -ne $root.OpenSubKey($verb))"
exit 0
