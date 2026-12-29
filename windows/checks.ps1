# Dot-sourced by build.ps1. Only test builds see this disposable sandbox.
$lab = Join-Path $cache ('check-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $lab

function Invoke-LiteCheck {
    param([string]$Program, [string[]]$Options = @(), [int]$Expected = 0)
    $flags = @{ FilePath = $Program; WorkingDirectory = $lab; WindowStyle = 'Hidden'; PassThru = $true }
    if ($Options.Count) { $flags.ArgumentList = $Options }
    $child = Start-Process @flags
    if (-not $child.WaitForExit(60000)) {
        $child.Kill()
        throw "Test timed out: $Program"
    }
    if ($child.ExitCode -ne $Expected) {
        if (Test-Path -LiteralPath "$lab\check.txt") { Get-Content -LiteralPath "$lab\check.txt" }
        throw "Unexpected test result for $Program (got $($child.ExitCode), expected $Expected)"
    }
}

$fixture = Join-Path $lab 'fixture\.codex\sessions'
$null = New-Item -Path $fixture -ItemType Directory -Force
$stamp = [datetime]::UtcNow.ToString('o')
$rows = @(
    @{timestamp=$stamp; type='session_meta'; payload=@{id='private-example'}}
    @{timestamp=$stamp; type='token_usage_record'; payload=@{
        thread_id='private-example'; response_id='reply'; turn_id='turn'; model='gpt-6.3-astra'
        usage=@{input_tokens=100000; output_tokens=5000; cached_input_tokens=0; service_tier='default'}
    }}
)
$rows | ForEach-Object { ConvertTo-Json $_ -Depth 8 -Compress } | Set-Content -LiteralPath "$fixture\rollout-example.jsonl" -Encoding utf8NoBOM
Copy-Item -LiteralPath "$portable\meter.exe" -Destination "$lab\meter.exe"
Invoke-LiteCompiler "/out:$lab\bridge.exe" /define:TEST /r:System.Web.Extensions.dll "$PSScriptRoot\Bridge.cs" "$PSScriptRoot\BridgeChecks.cs"
Invoke-LiteCheck "$lab\bridge.exe"
Write-Output 'Scanner bridge, fixed errors, summary IO and PNG checks passed.'

if ($Test) {
    # TEST redirects all files to this folder and omits Windows uninstall registration.
    $previous = $env:LITE_TEST_SANDBOX
    $env:LITE_TEST_SANDBOX = Join-Path $lab 'sandbox'
    $target = Join-Path $env:LITE_TEST_SANDBOX 'Programs\QuotaLens Lite'
    $menu = Join-Path $env:LITE_TEST_SANDBOX 'menu\QuotaLens Lite.lnk'
    try {
        $setup = Join-Path $lab 'install.exe'
        Invoke-LiteCompiler "/out:$lab\remove.exe" '/define:TEST,REMOVER' @setupSources
        Invoke-LiteCompiler "/out:$setup" /define:TEST "/resource:$archive,portable.zip" "/resource:$lab\remove.exe,remove.exe" @setupSources
        $flags = @('--silent', '--no-launch')
        Invoke-LiteCheck $setup $flags
        if (-not (Test-Path -LiteralPath $menu)) { throw 'Missing Start menu shortcut' }
        foreach ($name in $files) {
            if ((Get-FileHash -LiteralPath "$target\$name").Hash -ne (Get-FileHash -LiteralPath "$portable\$name").Hash) {
                throw "Install mismatch: $name"
            }
        }
        [IO.File]::WriteAllText("$target\unrelated.txt", 'keep')
        [IO.File]::WriteAllText("$target\meter.exe", 'previous')
        $hold = [Threading.Mutex]::new($false, 'Local\QuotaLensLite.Tests')
        try { Invoke-LiteCheck $setup $flags 2 } finally { $hold.Dispose() }
        $locked = [IO.File]::OpenRead("$target\WebView2Loader.dll")
        try { Invoke-LiteCheck $setup $flags 1 } finally { $locked.Dispose() }
        if ([IO.File]::ReadAllText("$target\meter.exe") -cne 'previous') { throw 'Previous version was not restored' }
        Invoke-LiteCheck $setup $flags
        if ((Get-FileHash -LiteralPath "$target\meter.exe").Hash -ne (Get-FileHash -LiteralPath "$portable\meter.exe").Hash) {
            throw 'Upgrade did not install the new scanner'
        }
        Invoke-LiteCheck "$target\Uninstall.exe" @('--uninstall','--silent')
        $left = @(Get-ChildItem -LiteralPath $target -Force)
        if ($left.Count -ne 1 -or $left[0].Name -ne 'unrelated.txt' -or (Test-Path -LiteralPath $menu)) {
            throw 'Uninstall inventory mismatch'
        }
        Write-Output 'Offline install, running-app lock, failed-upgrade rollback, upgrade and uninstall checks passed.'
    } finally { $env:LITE_TEST_SANDBOX = $previous }
}

if ($QA) {
    foreach ($name in $entries.Keys) {
        if ($name.EndsWith('.dll')) { Copy-Item -LiteralPath "$portable\$name" -Destination $lab }
    }
    Invoke-LiteCompiler "/out:$lab\PageChecks.exe" /define:QA @hostSources "$PSScriptRoot\PageChecks.cs"
    Invoke-LiteCheck "$lab\PageChecks.exe"
    Write-Output "Synthetic WebView2 QA passed, screenshots in $lab"
}
