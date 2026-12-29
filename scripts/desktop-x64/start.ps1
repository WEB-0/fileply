# Invoked once in Microsoft's interactive deployment test session.
$ErrorActionPreference = 'Stop'
function Send-Progress([string] $Message) {
    $port = [IO.Ports.SerialPort]::new('COM1', 115200)
    try {
        $port.Open()
        $port.WriteLine($Message)
        $port.BaseStream.Flush()
    } finally { $port.Dispose() }
}
try {
    Send-Progress 'Fileply unpacking test media'
    $file = Join-Path $PSScriptRoot 'Fileply.zip'
    $expected = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Fileply.sha256')).Trim()
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
        throw 'Test archive hash mismatch'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($file, 'C:\FileplyKit')
    Set-Location 'C:\FileplyKit'
    & .\guest.ps1
} catch {
    Send-Progress "Fileply startup error $($_.Exception.GetType().Name) line $($_.InvocationInfo.ScriptLineNumber)"
    Send-Progress 'FILEPLY_RESULT FAIL'
    exit 1
}
