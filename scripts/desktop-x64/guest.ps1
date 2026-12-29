# Windows PowerShell 5.1, run once in the disposable desktop session.
# The payload beside this script can be on a read-only drive.
$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
$OutputEncoding = $utf8
$results = 'C:\FileplyResults'
$log = "$results\guest.log"
$exe = "$PSScriptRoot\Fileply.exe"
$node = "$PSScriptRoot\node\node.exe"
$source = "$PSScriptRoot\source"
$report = [ordered]@{ result = 'FAIL'; checks = @() }

function Open-SerialPort([string] $Name) {
    $port = [IO.Ports.SerialPort]::new($Name, 115200, [IO.Ports.Parity]::None, 8, [IO.Ports.StopBits]::One)
    $port.Encoding = [Text.Encoding]::ASCII
    $port.NewLine = [string][char]10
    $port.WriteTimeout = 60000
    $port.Open()
    return $port
}

# Only controlled progress messages go to COM1. Never relay child output there.
function Write-Status([string] $Message) {
    $line = 'Fileply ' + $Message
    $progressPort.WriteLine($line)
    Write-Host $line
    [IO.File]::AppendAllText($log, $line + [Environment]::NewLine, $utf8)
}

function Get-BrowserVersion([string] $RelativePath) {
    $x86 = [Environment]::GetFolderPath('ProgramFilesX86')
    $versions = foreach ($root in @($x86, $env:ProgramFiles, $env:LOCALAPPDATA)) {
        foreach ($file in (Get-ChildItem -Path "$root\Microsoft\$RelativePath" -File -ErrorAction SilentlyContinue)) {
            $v = $file.VersionInfo
            [version]::new($v.FileMajorPart, $v.FileMinorPart, $v.FileBuildPart, $v.FilePrivatePart)
        }
    }
    $versions | Sort-Object -Descending | Select-Object -First 1
}

function Test-Desktop {
    Write-Status 'Checking Windows 11 Enterprise Evaluation x64'
    $os = Get-CimInstance Win32_OperatingSystem -Property ProductType, BuildNumber
    $cpu = Get-CimInstance Win32_Processor -Property Architecture | Select-Object -First 1
    $report.build = [int]$os.BuildNumber
    $report.edition = Get-ItemPropertyValue 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' EditionID
    if ($os.ProductType -ne 1 -or $report.build -lt 22000 -or
        $report.edition -notin @('EnterpriseEval', 'EnterpriseNEval', 'EnterpriseSEval', 'EnterpriseSNEval') -or
        $cpu.Architecture -ne 9 -or ![Environment]::Is64BitOperatingSystem) {
        throw 'Unexpected Windows edition or architecture'
    }
    $report.arch = 'x64'
    Write-Status "Build $($report.build) $($report.edition) x64. Waiting for Explorer"
    if (![Environment]::UserInteractive -or [Diagnostics.Process]::GetCurrentProcess().SessionId -eq 0) {
        throw 'No interactive desktop'
    }
    # First logon can start this script before the shell is ready.
    Add-Type -Name Desktop -Namespace FileplyTest -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetShellWindow();
'@
    $deadline = [DateTime]::UtcNow.AddMinutes(2)
    while ([FileplyTest.Desktop]::GetShellWindow() -eq [IntPtr]::Zero) {
        if ([DateTime]::UtcNow -ge $deadline) { throw 'Explorer did not start' }
        Start-Sleep -Seconds 2
    }
    $report.interactive = $true
    Write-Status 'Interactive desktop ready. Checking Edge and WebView2'
    $edge = Get-BrowserVersion 'Edge\Application\msedge.exe'
    $runtime = Get-BrowserVersion 'EdgeWebView\Application\*\msedgewebview2.exe'
    $report.edge = [string]$edge
    $report.webview2 = [string]$runtime
    if (!$edge) { Write-Status 'Edge executable missing' }
    else { Write-Status "Edge $edge" }
    if (!$runtime) { Write-Status 'WebView2 executable missing' }
    else { Write-Status "WebView2 $runtime (requires 131.0.2903.40 or newer)" }
    if (!$edge) { throw 'Edge missing' }
    if (!$runtime) { throw 'WebView2 missing' }
    if ($runtime -lt [version]'131.0.2903.40') { throw 'WebView2 version too old' }
}

function Invoke-Check([string] $Name, [string] $Program, [string] $Arguments, [int] $Minutes) {
    Write-Status "Starting $Name"
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $proc = [Diagnostics.Process]::new()
    $info = $proc.StartInfo
    $info.FileName = $Program
    $info.Arguments = $Arguments
    $info.WorkingDirectory = $source
    $info.UseShellExecute = $false
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = $utf8
    $info.StandardErrorEncoding = $utf8
    $code = -1
    $details = ''
    try {
        [void]$proc.Start()
        # Drain both pipes concurrently, including while WebView2 is running.
        $out = $proc.StandardOutput.ReadToEndAsync()
        $err = $proc.StandardError.ReadToEndAsync()
        while (!$proc.WaitForExit(30000)) {
            if ($timer.Elapsed.TotalMinutes -ge $Minutes) {
                $proc.Kill()
                throw 'Test timeout'
            }
            Write-Status "$Name running $([int]$timer.Elapsed.TotalSeconds)s"
        }
        if (!$out.Wait(10000) -or !$err.Wait(10000)) { throw 'Output timeout' }
        $details = $out.Result + [Environment]::NewLine + $err.Result
        $code = $proc.ExitCode
    } catch {
        $details = $_.Exception.Message
    } finally { $proc.Dispose() }
    $seconds = [int]$timer.Elapsed.TotalSeconds
    $report.checks += [ordered]@{ name = $Name; exitCode = $code; seconds = $seconds }
    $details = $details -replace '(?i)[A-Z]:[\\/]Users[\\/][^\\/\r\n]+', '<profile>'
    $details = $details -replace '(?i)(authorization|token|password|cookie)[:=][^\r\n]+', '$1=<redacted>'
    [IO.File]::WriteAllText("$results\$Name.log", "Exit $code ($seconds s)" + [Environment]::NewLine + $details, $utf8)
    Write-Status "$Name exit $code ($seconds s)"
}

function Send-Report {
    if ('COM2' -notin [IO.Ports.SerialPort]::GetPortNames()) { return }
    Add-Type -AssemblyName System.IO.Compression
    # Include only this run's known result files. Retry without verbose logs
    # if the complete Base64 line would exceed the host's 400 KB limit.
    $summary = @('result.json', 'guest.log', 'edge.md')
    $files = $summary + @($report.checks | ForEach-Object { $_.name + '.log' })
    foreach ($attempt in 1, 2) {
        $buffer = [IO.MemoryStream]::new()
        try {
            $zip = [IO.Compression.ZipArchive]::new($buffer, [IO.Compression.ZipArchiveMode]::Create, $true)
            try {
                foreach ($name in $files) {
                    $path = "$results\$name"
                    if (![IO.File]::Exists($path)) { continue }
                    $bytes = [IO.File]::ReadAllBytes($path)
                    $stream = $zip.CreateEntry($name).Open()
                    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
                }
            } finally { $zip.Dispose() }
            if ($buffer.Length -le 299997) {
                $port = Open-SerialPort 'COM2'
                try {
                    $port.WriteLine([Convert]::ToBase64String($buffer.ToArray()))
                    $port.BaseStream.Flush()
                } finally { $port.Dispose() }
                return
            }
        } finally { $buffer.Dispose() }
        $files = $summary
    }
    throw 'Report exceeds size limit'
}

$progressPort = Open-SerialPort 'COM1'
try {
    # A non-console logon launcher can lack an attached console handle.
    try { [Console]::OutputEncoding = $utf8 } catch { }
    [void][IO.Directory]::CreateDirectory($results)
    [IO.File]::WriteAllText($log, '', $utf8)
    $env:GITHUB_STEP_SUMMARY = "$results\edge.md"
    [IO.File]::WriteAllText($env:GITHUB_STEP_SUMMARY, '', $utf8)
    Test-Desktop
    Write-Status 'Checking preview and test payload'
    $env:PATH = "$PSScriptRoot\node;$PSScriptRoot\python;$env:PATH"
    $env:RUNNER_TEMP = 'C:\FileplyTestFiles'
    [void][IO.Directory]::CreateDirectory($env:RUNNER_TEMP)
    $env:PYTHONUTF8 = '1'
    $env:PYTHONIOENCODING = 'utf-8'
    foreach ($path in $exe, $node, "$PSScriptRoot\python\python.exe", "$source\tests\windows-preview.cjs") {
        if (![IO.File]::Exists($path)) { throw 'Incomplete test payload' }
    }
    $report.fileply = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion
    if ($report.fileply -notmatch '^\d+\.\d+\.\d+-preview$' -or
        [Reflection.AssemblyName]::GetAssemblyName($exe).ProcessorArchitecture -ne 'MSIL') {
        throw 'Expected an AnyCPU Fileply preview'
    }
    $report.sha256 = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
    Write-Status "Fileply $($report.fileply) AnyCPU"
    Invoke-Check 'self-test' $exe '--self-test' 3
    Invoke-Check 'windows-test' $exe '--windows-test' 5
    Invoke-Check 'edge' $node ('tests\windows-preview.cjs "' + $exe + '" msedge') 105
    $env:FILEPLY_CAD = '1'
    Invoke-Check 'unit' $node '--test' 10
    if ($report.checks.Count -eq 4 -and !($report.checks | Where-Object { $_.exitCode -ne 0 })) {
        $report.result = 'PASS'
    }
} catch {
    $report.failure = $_.Exception.GetType().Name
    if ($_.Exception.Message -in @('Edge missing', 'WebView2 missing', 'WebView2 version too old',
        'Unexpected Windows edition or architecture', 'No interactive desktop', 'Explorer did not start',
        'Incomplete test payload', 'Expected an AnyCPU Fileply preview')) {
        $report.failure = $_.Exception.Message
    }
    Write-Status "Guest error $($report.failure) at line $($_.InvocationInfo.ScriptLineNumber)"
} finally {
    try {
        [IO.File]::WriteAllText("$results\result.json", ($report | ConvertTo-Json -Depth 4), $utf8)
    } catch { $report.result = 'FAIL' }
    try { Send-Report } catch { $progressPort.WriteLine('Fileply optional report transfer failed') }
    $progressPort.WriteLine("FILEPLY_RESULT $($report.result)")
    $progressPort.BaseStream.Flush()
    $progressPort.Dispose()
}
if ($report.result -ne 'PASS') { exit 1 }
exit 0
