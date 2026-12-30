# Release verification only. Never run on a self-hosted runner or personal computer.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)] [string] $OldExe,
    [switch] $CurrentOnly
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'WEB-0/fileply' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Requires the isolated Fileply GitHub-hosted Windows job'
}
if (Get-Process -Name Fileply -ErrorAction SilentlyContinue) { throw 'A Fileply instance is already running' }
$OldExe = (Resolve-Path -LiteralPath $OldExe).Path
$oldHash = '8394732075d1568d363e969beb0e571cb9b3d099d97c8162ffab5cea8df4c4f4'
if ((Get-FileHash -LiteralPath $OldExe).Hash -ne $oldHash -or
    [Reflection.AssemblyName]::GetAssemblyName($OldExe).Version.ToString() -ne '2.4.0.0') {
    throw 'Old executable differs from the published 240'
}
$expected = $oldHash
if (!$CurrentOnly) {
    $feed = (Resolve-Path -LiteralPath 'app-updates/v1/windows.txt').Path
    $exe = (Resolve-Path -LiteralPath 'downloads/Fileply.exe').Path
    $manifest = Get-Content -LiteralPath $feed
    $expected = (Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
    if ($manifest[2] -ne '241' -or $manifest[4] -ne $expected -or
        [Reflection.AssemblyName]::GetAssemblyName($exe).Version.ToString() -ne '2.4.1.0') {
        throw 'Expected the signed 241 checkout'
    }
    $check = Start-Process $OldExe -ArgumentList ('--verify-app-update "' + $feed + '" "' + $exe + '" 240') -Wait -PassThru
    if ($check.ExitCode -ne 0) { throw 'Published 240 did not accept the 241 signature' }
    Write-Output 'PASS 240 verified the newer 241 receipt, signed hash and image in read-only mode'
}
$vswhere = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
$compiler = & $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild\Current\Bin\Roslyn\csc.exe' |
    Select-Object -First 1
if (!$compiler) { throw 'Requires the hosted Roslyn compiler' }
$nonce = [Guid]::NewGuid().ToString('N')
$root = Join-Path $env:SystemDrive "fileply-qa-$nonce"
$src = Join-Path $root 'UpgradeCheck.cs'
$driver = Join-Path $root 'UpgradeCheck.exe'
$log = Join-Path $root 'result.log'
$null = New-Item -ItemType Directory -Path $root
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
if ([int](& $node -p 'process.versions.node.split(".")[0]') -lt 22) { throw 'Node 22+ required for the fixture' }
[IO.File]::WriteAllText("$root\node.txt",$node)
@'
const fs=require('node:fs');
const assert=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=msg=>fs.appendFileSync('webview.log',msg+'\n');
const deadline=setTimeout(()=>{log('Timeout in WebView2 demo');process.exit(1)},42000);
async function main(){
  const port=Number(process.argv[2]);
  assert.ok(Number.isInteger(port)&&port>1024&&port<65536);
  let page;
  for(let i=0;i<90;i++){
    try{
      const info=await fetch('http://127.0.0.1:'+port+'/json/list',{redirect:'error',signal:AbortSignal.timeout(1500)});
      const list=await info.json();
      page=list.find(x=>x.type==='page'&&x.url.startsWith('https://fileply.invalid/index.html'));
      if(page)break;
    }catch{}
    await sleep(250);
  }
  assert.ok(page,'Isolated Fileply workspace did not load');
  const u = new URL(page.webSocketDebuggerUrl);
  assert.ok(u.origin==='ws://127.0.0.1:'+port&&u.pathname.startsWith('/devtools/page/'));
  const socket=new WebSocket(u.href);
  await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no});
  let id=0;
  async function evaluate(expression){
    return new Promise((ok,no)=>{
      const rid=++id;
      socket.onmessage=({data})=>{
        const m=JSON.parse(data);if(m.id!==rid)return;
        if(m.error||m.result.exceptionDetails) return no(Error('Workspace operation failed at step '+rid));
        ok(m.result.result.value)
      };
      socket.send(JSON.stringify({id:rid,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));
    });
  }
  try{
    let ready=false;
    for(let i=0;i<48;i++){
      if(await evaluate("location.origin==='https://fileply.invalid' && location.pathname==='/index.html' && !!window.fileplyDesktop && !!window.fileplyCleanupWindow && document.readyState==='complete'")) {ready=true;break}
      await sleep(150);
    }
    assert.ok(ready,'Not the installed Fileply workspace');
    await evaluate("location.hash='#/cleaner'");
    for(let i=0;i<55;i++){
      if(await evaluate("!!document.querySelector('.cl-demo')"))break;
      await sleep(150);
    }
    assert.ok(await evaluate("/베타|beta/i.test(document.querySelector('.tool-head .tool-badge')?.textContent)"),'Beta badge');
    assert.ok(await evaluate("/30(일 이상| days)/.test(document.querySelector('.cl-front-copy p')?.textContent)"),'30 day default');
    await evaluate("document.querySelector('.cl-demo').click()");
    let count;
    for(let i=0;i<30;i++){
      count=await evaluate("document.querySelectorAll('.cl-row').length");
      if(count===8)break;
      await sleep(150);
    }
    assert.equal(count,8);
    log('PASS post-upgrade native 241 WebView2 demo, beta badge, 30 days, 8 candidates, example only');
  }finally{socket.close()}
}
main().then(()=>{clearTimeout(deadline);process.exit(0)}).catch(e=>{log(String(e).slice(0,145));process.exit(1)});
'@ | Set-Content -LiteralPath "$root\webview.cjs" -Encoding utf8
Copy-Item -LiteralPath $OldExe -Destination "$root\original.exe"
# The driver launches the unchanged EXE outside its own process. It exercises
# the actual tray commands through WinForms accessibility, never the updater
# internals. No click on "Check for updates", file picker or scan button.
@'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Accessibility;
using System.Windows.Automation;

static class UpgradeCheck
{
    const string Current = "앱이 최신 상태입니다", Pending = "종료할 때 앱 업데이트 적용";
    const string BetaItem = "저장 공간 정리 (베타)…", BetaWindow = "Fileply  ·  저장 공간 정리 (베타)";
    static readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string path = Path.Combine(root, "app", "Fileply.exe");
    static void Log(string message) { File.AppendAllText(Path.Combine(root, "result.log"), DateTime.UtcNow.ToString("u")+" "+message+Environment.NewLine, new UTF8Encoding(false)); }
    static void Require(bool ok, string message) { if (!ok) throw new InvalidOperationException(message); }
    static string Hash(string file) {
        using (var h = SHA256.Create())
        using (var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) return BitConverter.ToString(h.ComputeHash(s)).Replace("-", "").ToLowerInvariant();
    }
    static void VerifyImage(string version, string hash) {
        string v = AssemblyName.GetAssemblyName(path).Version.ToString(), digest = Hash(path);
        Log("path="+path+" version="+v+" SHA256="+digest);
        Require(v == version && hash == digest, "version or hash mismatch");
    }

    delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int cap);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int cap);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IAccessible acc);

    static bool Owned(IntPtr h, Process process) {
        uint pid;
        return !process.HasExited && GetWindowThreadProcessId(h, out pid) != 0 && pid == process.Id;
    }
    static List<IntPtr> Windows(Process process) {
        var handles = new List<IntPtr>();
        EnumWindows(delegate(IntPtr h, IntPtr unused) {
            if (Owned(h, process)) handles.Add(h);
            return true;
        }, IntPtr.Zero);
        return handles;
    }
    static string Title(IntPtr h) {
        var text = new StringBuilder(256);
        GetWindowText(h, text, text.Capacity);
        return text.ToString();
    }
    static string Class(IntPtr h) {
        var cls = new StringBuilder(256);
        GetClassName(h, cls, cls.Capacity);
        return cls.ToString();
    }
    static string Describe(Process process) {
        if (process.HasExited) return "exited "+process.ExitCode;
        return String.Join(" | ", Windows(process).Select(h=> Class(h)+" visible="+IsWindowVisible(h)+" title="+Title(h)));
    }

    sealed class Item {
        internal IAccessible Access;
        internal int Id;
        internal string Name;
        internal void Invoke() {
            Require(Name == "종료" || Name == BetaItem || Name == "새 작업창", "unapproved menu action");
            Require(Access.get_accName(Id) == Name, "menu changed");
            Log("Tray command: "+Name);
            Access.accDoDefaultAction(Id);
        }
    }
    static List<Item> ReadMenu(IntPtr h) {
        Guid iid = typeof(IAccessible).GUID;
        IAccessible client;
        var entries = new List<Item>();
        if (AccessibleObjectFromWindow(h, 0xFFFFFFFCu, ref iid, out client)!=0 || client==null) return entries;
        int count = Math.Min(client.accChildCount, 48);
        for(int i=1;i<=count;++i) {
            var child = client.get_accChild(i) as IAccessible;
            var item = new Item { Access = child ?? client, Id = child==null ? i : 0 };
            item.Name = item.Access.get_accName(item.Id);
            if(!String.IsNullOrEmpty(item.Name)) entries.Add(item);
        }
        return entries;
    }
    // A noninteractive CI desktop may have no Explorer notification area.
    // Submit WinForms' normal tray right-click callback only to the hidden
    // native window of our own --tray process, then use MSAA for the menu.
    static void OpenMenu(Process process) {
        const int WM_RBUTTONUP = 0x0205;
        var field = typeof(NotifyIcon).GetField("WM_TRAYMOUSEMESSAGE", BindingFlags.NonPublic | BindingFlags.Static);
        int callback = field!=null && field.IsLiteral ? Convert.ToInt32(field.GetRawConstantValue()) : 0x800;
        foreach(var h in Windows(process)) {
            if (IsWindowVisible(h) || !Class(h).StartsWith("WindowsForms", StringComparison.Ordinal) || Title(h)!="") continue;
            if(Owned(h, process)) PostMessage(h, callback, new IntPtr(1), new IntPtr(WM_RBUTTONUP));
        }
    }
    static List<Item> WaitMenu(Process process, string expected) {
        string last = "";
        var timer = Stopwatch.StartNew();
        int missing = 0;
        while(timer.Elapsed.TotalSeconds < 80) {
            if (process.HasExited) throw new Exception("Tray process exited "+process.ExitCode);
            List<Item> entries = null;
            foreach(var h in Windows(process)) {
                if (!IsWindowVisible(h) || !Class(h).StartsWith("WindowsForms",StringComparison.Ordinal)) continue;
                try {
                    var menu = ReadMenu(h);
                    if (menu.Any(item=>item.Name=="종료") && menu.Any(item=>item.Name=="앱 자동 업데이트")) { entries=menu; break; }
                } catch(COMException) { } catch(ArgumentException) { }
            }
            if(entries!=null) {
                missing = 0;
                string state = String.Join(" | ", entries.Select(item=>item.Name));
                if(state!=last) { Log("Tray: "+state); last=state; }
                if(expected==null || entries.Any(item=>item.Name==expected)) return entries;
                if (state.Contains("앱 업데이트 확인 실패") || state.Contains("일반 권한으로") || state.Contains("앱 자동 업데이트 꺼짐"))
                    throw new Exception("Automatic check unavailable");
            } else {
                if(missing++%4==0) OpenMenu(process);
                if(missing==16) Log("Waiting for tray: "+Describe(process));
                if(missing>80) break;
            }
            Thread.Sleep(250);
        }
        throw new Exception("Missing tray state "+expected+": "+Describe(process));
    }
    static Process Start(string version, string hash) {
        VerifyImage(version, hash);
        Process app;
        if(version=="2.4.1.0") {
            // Observe the normal shell confirmation from a different process.
            // UI Automation should not interact with its own modal dialog.
            var self=Assembly.GetExecutingAssembly().Location;
            using(var launcher=Process.Start(new ProcessStartInfo(self, "--launch-241 "+hash) {UseShellExecute=false, WorkingDirectory=root})) {
                var timer=Stopwatch.StartNew();
                while(!launcher.WaitForExit(550) && timer.Elapsed.TotalSeconds < 40) {
                    try {
                        if(CheckOpen(launcher,path,hash)) {
                            Log("Requested normal launch of updated image");
                            if(launcher.WaitForExit(5000)) break;
                        }
                    } catch(Exception ex) { Log("Launch confirmation: "+ex.Message); }
                }
                Require(launcher.HasExited && launcher.ExitCode==0,"Launch not confirmed");
                app=Process.GetProcessById(Int32.Parse(File.ReadAllText(Path.Combine(root,"started.txt"))));
            }
        } else app=Process.Start(new ProcessStartInfo(path,"--tray") {UseShellExecute=true, Verb="open",WorkingDirectory=Path.GetDirectoryName(path)});
        Require(app!=null, "Start failed");
        // Keep a real process handle alive for ExitCode after GetProcessById.
        Require(app.Handle!=IntPtr.Zero, "Could not retain tray handle");
        app.WaitForInputIdle(12000);
        Require(!app.HasExited && String.Equals(app.MainModule.FileName,path,StringComparison.OrdinalIgnoreCase), "Unexpected running process");
        Log("Started --tray at "+app.MainModule.FileName+" PID="+app.Id);
        return app;
    }
    static void Quit(Process process, List<Item> menu) {
        menu.Single(item=>item.Name=="종료").Invoke();
        Require(process.WaitForExit(35000) && process.ExitCode==0,"Tray quit failed: "+Describe(process));
        Log("PASS normal tray quit, exit 0");
    }
    // Inspect only the new WebView2 workspace in this disposable QA account.
    static void CheckExample(Process process, List<Item> menu) {
        menu.Single(item=>item.Name=="새 작업창").Invoke();
        var timer = Stopwatch.StartNew();
        IntPtr window=IntPtr.Zero;
        while(timer.Elapsed.TotalSeconds<12 && window==IntPtr.Zero){
            Thread.Sleep(200);
            window=Windows(process).FirstOrDefault(h=>IsWindowVisible(h) && Title(h)=="Fileply" && Owned(h,process) && Class(h).StartsWith("WindowsForms",StringComparison.Ordinal));
        }
        Require(window!=IntPtr.Zero,"New workspace did not appear");
        int port=Int32.Parse(File.ReadAllText(Path.Combine(root,"port.txt")));
        string node=File.ReadAllText(Path.Combine(root,"node.txt"));
        using(var probe=Process.Start(new ProcessStartInfo(node,"webview.cjs "+port) {UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root})) {
            bool done=probe.WaitForExit(46000);
            string result=Path.Combine(root,"webview.log");
            if(File.Exists(result)) Log(File.ReadAllText(result).Trim());
            Require(done && probe.ExitCode==0 && File.ReadAllText(result).StartsWith("PASS post-upgrade"),"WebView2 demo not verified");
        }
        Require(Owned(window,process) && PostMessage(window,0x0010,IntPtr.Zero,IntPtr.Zero),"Close workspace failed");
        timer.Restart();
        while(Owned(window,process) && IsWindowVisible(window) && timer.Elapsed.TotalSeconds<8) Thread.Sleep(100);
        Require(!Owned(window,process) || !IsWindowVisible(window),"Workspace did not close");
    }
    static void CheckBeta(Process process, List<Item> menu) {
        menu.Single(item=>item.Name==BetaItem).Invoke();
        var timer=Stopwatch.StartNew();
        while(timer.Elapsed.TotalSeconds<15) {
            foreach(var h in Windows(process)) {
                if (!IsWindowVisible(h) || Title(h)!=BetaWindow || !Owned(h,process)) continue;
                Log("PASS beta menu and window title: "+Title(h)+"; no scan requested");
                Require(PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero),"Close cleanup window failed");
                while(Owned(h,process) && IsWindowVisible(h) && timer.Elapsed.TotalSeconds<20) Thread.Sleep(100);
                Require(!Owned(h,process) || !IsWindowVisible(h),"Cleanup window did not close");
                return;
            }
            Thread.Sleep(200);
        }
        throw new Exception("Beta window missing: "+Describe(process));
    }
    // Observe only the fresh QA profile and the isolated Fileply install tree.

    static string Snapshot() {
        string output = "FailedBuild="+Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Fileply\Desktop","FailedBuild",0);
        foreach(var p in Process.GetProcessesByName("Fileply")) using(p) {
            try { output += " PID="+p.Id+" path="+p.MainModule.FileName+" "+Describe(p); }
            catch(Exception ex) { output+=" "+ex.GetType().Name; }
        }
        foreach(var item in Directory.GetFileSystemEntries(Path.GetDirectoryName(path))) {
            output += " file="+Path.GetFileName(item);
            if(Directory.Exists(item) && item.EndsWith(".update")) {
                var candidate=Path.Combine(item,"Fileply.exe");
                if(File.Exists(candidate)) output += " staged candidate="+Hash(candidate);
            }
        }
        EnumWindows(delegate(IntPtr h,IntPtr u){
            if(!IsWindowVisible(h)) return true;
            var title=Title(h);
            if(Class(h)=="#32770" || title.Contains("Security") || title.Contains("Fileply") || title.Contains("SmartScreen")) {
                uint pid;
                GetWindowThreadProcessId(h,out pid);
                output += " Dialog owner="+pid+" class="+Class(h)+" caption="+title;
            }
            return true;
        },IntPtr.Zero);
        return output;
    }
    // Test the normal Run button of the Windows Open File confirmation.
    // Only a Fileply.exe independently verified against the signed 241 digest
    // and opened by the known 240 helper (or this QA process) is eligible.
    // Leave SmartScreen, policy denials, elevation, and preferences untouched.
    static bool CheckOpen(Process owner, string candidate, string digest) {
        foreach(var h in Windows(owner)) {
            if(!IsWindowVisible(h) || Class(h)!="#32770" || Title(h)!="Open File - Security Warning") continue;
            Thread.Sleep(1800);
            if(!IsWindowVisible(h) || !Owned(h,owner) || Title(h)!="Open File - Security Warning") continue;
            var pane = AutomationElement.FromHandle(h);
            var controls = pane.FindAll(TreeScope.Descendants, Condition.TrueCondition).Cast<AutomationElement>().ToArray();
            var captions = controls.Select(c=>c.Current.Name ?? "").Where(n=>n!="").ToArray();
            Log("Open File confirmation: "+String.Join(" | ",captions));
            string suffix=candidate.Substring(candidate.Length-22);
            if(!captions.Any(n=>n.EndsWith(suffix,StringComparison.OrdinalIgnoreCase))) return false;
            var btn = controls.SingleOrDefault(c=>c.Current.ControlType==ControlType.Button &&
                c.Current.Name.Replace("&","")=="Run" && c.Current.IsEnabled);
            if(btn==null) return false;
            Require(Owned(h,owner) && Path.GetFileName(candidate)=="Fileply.exe" && File.Exists(candidate)
                && Hash(candidate)==digest && AssemblyName.GetAssemblyName(candidate).Version.ToString()=="2.4.1.0", "Cannot validate the Open File source");
            Require((File.GetAttributes(candidate)&FileAttributes.ReparsePoint)==0, "Unexpected reparse point");
            Log("TEST USER chose Run for signed 241 only, SHA256="+digest+" path="+candidate);
            ((InvokePattern)btn.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
            Thread.Sleep(1200);
            return true;
        }
        return false;
    }
    static void CheckHelper(string expected, string old) {
        string installers=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Fileply","Installers");
        var stage=Directory.GetDirectories(Path.GetDirectoryName(path),"Fileply-*.update");
        if(stage.Length!=1) return;
        foreach(var proc in Process.GetProcessesByName("Fileply")) using(proc) {
            if(proc.HasExited) continue;
            string exe=proc.MainModule.FileName, parent=Path.GetDirectoryName(exe);
            if(!String.Equals(Path.GetDirectoryName(parent),installers,StringComparison.OrdinalIgnoreCase) ||
               !Path.GetFileName(parent).EndsWith("-"+old,StringComparison.Ordinal) || Hash(exe)!=old) continue;
            if(CheckOpen(proc, Path.Combine(stage[0],"Fileply.exe"),expected)) return;
        }
    }
    static void WaitSwap(string expected,string old) {
        string last = "";
        var timer = Stopwatch.StartNew();
        while(timer.Elapsed.TotalSeconds < 55) {
            try { CheckHelper(expected,old); } catch(InvalidOperationException) { throw; } catch(Exception ex) { Log("Open File observation "+ex.Message); }
            try { string state=Snapshot(); if (state!=last) { Log(state); last=state; } } catch(Exception ex) { Log("Diagnostic "+ex.GetType().Name); }
            try {
                if(File.Exists(path) && new FileInfo(path).Length==13714944 && Hash(path)==expected) {
                    Thread.Sleep(1500);
                    VerifyImage("2.4.1.0",expected);
                    Log("PASS actual automatic swap on quit in the same folder");
                    return;
                }
            } catch(IOException) { }
            Thread.Sleep(400);
        }
        throw new Exception("Swap not observed within the test period");
    }
    [STAThread]
    static int Main(string[] args) {
        try {
            var me = WindowsIdentity.GetCurrent();
            Require(!new WindowsPrincipal(me).IsInRole(WindowsBuiltInRole.Administrator),"Must be a standard profile");
            if(args.Length==2 && args[0]=="--launch-241") {
                Require(args[1]=="00d482fd40942a53395373346cec9d7bf2a515491dcf0924e0095f9164aa72db","Unknown candidate");
                VerifyImage("2.4.1.0",args[1]);
                var listener=new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback,0);
                listener.Start();
                int port=((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
                listener.Stop();
                File.WriteAllText(Path.Combine(root,"port.txt"),port.ToString());
                Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS","--remote-debugging-address=127.0.0.1 --remote-debugging-port="+port);
                using(var renewed=Process.Start(new ProcessStartInfo(path,"--tray") {UseShellExecute=true,Verb="open",WorkingDirectory=Path.GetDirectoryName(path)})) {
                    Require(renewed!=null,"Could not reopen application");
                    File.WriteAllText(Path.Combine(root,"started.txt"),renewed.Id.ToString());
                }
                return 0;
            }
            Require(me.User.Value == args[2],"Wrong profile");
            var drive=new DriveInfo(Path.GetPathRoot(path));
            Require(drive.DriveType==DriveType.Fixed && drive.DriveFormat=="NTFS","Fixed NTFS required");
            Log("PASS new standard account, local fixed NTFS, no pre-existing app state");
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.Copy(Path.Combine(root,"original.exe"),path,false);
            Require(File.GetAccessControl(path).GetOwner(typeof(SecurityIdentifier)).Equals(me.User),"App not owned by test account");
            Log("PASS user-owned portable application");
            bool currentOnly=args[0]==args[1];
            using(var process=Start("2.4.0.0",args[0])) {
                var menu=WaitMenu(process,currentOnly ? Current : Pending);
                Require(menu.Any(item=>item.Name=="저장 공간 정리…"), "Unexpected 240 menu");
                VerifyImage("2.4.0.0",args[0]);
                Quit(process,menu);
            }
            if(currentOnly) { Log("PASS 240 baseline only"); return 0; }
            WaitSwap(args[1],args[0]);
            Require(!Process.GetProcessesByName("Fileply").Any(p=>!p.HasExited && String.Equals(p.MainModule.FileName,path,StringComparison.OrdinalIgnoreCase)), "Unexpected auto restart");
            using(var process=Start("2.4.1.0",args[1])) {
                var menu=WaitMenu(process,Current);
                CheckBeta(process,menu);
                var reopened=WaitMenu(process,Current);
                Require(!reopened.Any(item=>item.Name==Pending), "Unexpected repeat download");
                CheckExample(process,reopened);
                var final=WaitMenu(process,Current);
                Require(!final.Any(item=>item.Name==Pending), "Unexpected repeat download after demo");
                Quit(process,final);
            }
            VerifyImage("2.4.1.0",args[1]);
            Log("PASS automatic 240 to 241 and native 241 restart");
            return 0;
        } catch(Exception ex) { Log("FAIL "+ex); return 1; }
    }
}
'@ | Set-Content -LiteralPath $src -Encoding utf8
$wpf=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\WPF'
& $compiler "/r:$wpf\WindowsBase.dll" "/r:$wpf\UIAutomationClient.dll" "/r:$wpf\UIAutomationTypes.dll" /nologo /langversion:7.2 /target:exe /platform:anycpu /codepage:65001 /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:Accessibility.dll "/out:$driver" $src
if ($LASTEXITCODE -ne 0) { throw 'Driver compilation failed' }
$name = 'fpqa' + $nonce.Substring(0,12)
$password = ConvertTo-SecureString ('Fp7!' + [Guid]::NewGuid().ToString('N')) -AsPlainText -Force
$account = $null
try {
    $account = New-LocalUser -Name $name -Password $password
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account
    $sid = $account.SID.Value
    & icacls $root /grant "*${sid}:(OI)(CI)M" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to grant write access to the isolated fixture' }
    $request = [Diagnostics.ProcessStartInfo]::new($driver, "$oldHash $expected $sid")
    $request.WorkingDirectory = $root
    $request.UseShellExecute = $false
    $request.LoadUserProfile = $true
    $request.Domain = $env:COMPUTERNAME
    $request.UserName = $name
    $request.Password = $password
    $p = [Diagnostics.Process]::Start($request)
    $complete = $p.WaitForExit(170000)
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Encoding utf8 }
    if (!$complete) { throw 'Driver timeout' }
    if ($p.ExitCode -ne 0) { throw "Driver returned $($p.ExitCode)" }
    $after = (Get-FileHash -LiteralPath "$root\app\Fileply.exe").Hash.ToLowerInvariant()
    if ($after -ne $expected) { throw 'Final image hash differs from signed source' }
    Write-Output "PASS host-confirmed final image SHA256 $after"
} finally {
    $password.Dispose()
    if ($account) { Remove-LocalUser -SID $account.SID }
}
