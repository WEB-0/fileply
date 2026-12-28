# Release-only integration check in a disposable Windows CI directory.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:GITHUB_REF -ne 'refs/heads/codex/fileply-swap-222') { throw 'CI only' }
$folder = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N')))).FullName
$target = Join-Path $folder 'Fileply.exe'
$before = '601c3efbfa73e4cfcf95d339116031584f9505a3953d8869381e04537c3ce65b'
$after = '1b042c51f967fb03be4761090c8d631e29427daec8792bc38985adde906034b6'
Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/WEB-0/fileply/f25e2fda88e9ca967b56f2ee72dd377b38daa3ff/downloads/Fileply.exe' -OutFile $target
if ((Get-FileHash $target).Hash -ne $before) { throw 'Previous release mismatch' }
$receipt = (Resolve-Path 'app-updates/v1/windows.txt').Path
$next = (Resolve-Path 'downloads/Fileply.exe').Path
if ((Get-FileHash $next).Hash -ne $after) { throw 'New release mismatch' }
$p = Start-Process $target -ArgumentList '--verify-app-update app-updates/v1/windows.txt downloads/Fileply.exe 221' -Wait -PassThru -NoNewWindow
if ($p.ExitCode -ne 0) { throw 'Old release refused signed update' }
Write-Host '221 accepted signed update 222'
# Run the original installer on the fixture without starting a long-running tray process.
Add-Type -TypeDefinition @'
using System;
using System.Reflection;
using System.IO;
public static class ReleaseUpgradeTest {
    public static void Run(string target, string before, string receipt, string next) {
        var old = Assembly.Load(File.ReadAllBytes(target));
        var meta = old.GetType("Fileply.AppRelease", true);
        var flags = BindingFlags.Static | BindingFlags.NonPublic;
        var release = meta.GetMethod("Read", flags).Invoke(null, new object[] {receipt});
        var bytes = File.ReadAllBytes(next);
        meta.GetMethod("VerifyImage", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(release, new object[] {bytes});
        var installer = old.GetType("Fileply.AppInstaller",true);
        var fixture = Path.ChangeExtension(target,".offline");
        File.Copy(target, fixture);
        var candidate = Path.ChangeExtension(target,".candidate");
        File.WriteAllBytes(candidate,bytes);
        var swap = installer.GetMethod("Swap",flags);
        var args = new object[] {fixture, before, candidate, release, true};
        try { swap.Invoke(null, args); throw new Exception("Expected simulated failure"); }
        catch (TargetInvocationException e) {
            if (!(e.InnerException is InvalidDataException)) throw;
        }
        var hash = installer.GetMethod("HashFile",flags);
        if ((string)hash.Invoke(null, new object[]{fixture}) != before) throw new Exception("Rollback failed");
        File.WriteAllBytes(candidate,bytes);
        args[4] = false;
        swap.Invoke(null, args);
        if ((string)hash.Invoke(null, new object[]{fixture}) != (string)hash.Invoke(null, new object[]{next}))
            throw new Exception("Offline upgrade failed");
        Console.WriteLine("221 Swap verified: simulated failure rolled back, then 221 changed to 222 in place on inert fixture");
        Console.WriteLine("Starting separate interactive installation check with Windows Attachment Manager");
        installer.GetMethod("Install", flags).Invoke(null, new object[] {target, before, release, bytes});
    }
}
'@
try { [ReleaseUpgradeTest]::Run($target, $before, $receipt, $next) }
catch { Write-Host $_.Exception.GetBaseException().ToString(); throw }
if ((Get-FileHash $target).Hash -ne $after) { throw 'In-place installation mismatch' }
Write-Host '221 installer applied 222 at the same file path'
$p = Start-Process $target -ArgumentList '--windows-test' -Wait -PassThru -NoNewWindow
if ($p.ExitCode -ne 0) { throw "Updated shortcut or HOX and ODT launch failed: $($p.ExitCode)" }
Write-Host 'Updated EXE registered shortcut and opened HOX, ODT and TXT in WebView2 in order'
