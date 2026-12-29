param([switch]$Test, [switch]$QA)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$release = 'QuotaLens-Lite-1.0.0-Windows-x64'
$cache = Join-Path $root '.cache\windows'
$out = Join-Path $root 'out'
$portable = Join-Path $out "$release-portable"
$archive = "$portable.zip"
$installer = Join-Path $out "$release.exe"
$null = New-Item -ItemType Directory -Force -Path $cache, $portable

foreach ($file in 'assets\lite.ico','out\index.html','out\meter.exe','LICENSE','THIRD_PARTY_NOTICES.md') {
    if (-not (Test-Path -LiteralPath (Join-Path $root $file) -PathType Leaf)) { throw "Missing $file" }
}
if ((Get-Item -LiteralPath "$out\index.html").Length -ge 2MB) { throw 'WebView2 embedded document must be smaller than 2 MiB.' }

# Only the x64 loader, two managed wrappers and their notices are redistributed.
$sdk = Join-Path $root '.cache\WebView2.zip'
$version = '1.0.4370.26'
$sha = '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
if (-not (Test-Path -LiteralPath $sdk)) {
    $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    Invoke-WebRequest -Uri $url -OutFile $sdk -MaximumRetryCount 2
}
if ((Get-FileHash -LiteralPath $sdk -Algorithm SHA256).Hash -cne $sha) { throw 'WebView2 SDK checksum mismatch.' }
$entries = @{
    'Microsoft.Web.WebView2.Core.dll' = 'lib/net462/Microsoft.Web.WebView2.Core.dll'
    'Microsoft.Web.WebView2.WinForms.dll' = 'lib/net462/Microsoft.Web.WebView2.WinForms.dll'
    'WebView2Loader.dll' = 'runtimes/win-x64/native/WebView2Loader.dll'
    'WebView2-LICENSE.txt' = 'LICENSE.txt'
    'WebView2-NOTICE.txt' = 'NOTICE.txt'
}
$zip = [IO.Compression.ZipFile]::OpenRead($sdk)
try {
    foreach ($item in $entries.GetEnumerator()) {
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($item.Value), (Join-Path $portable $item.Key), $true)
    }
} finally { $zip.Dispose() }

function Invoke-LiteCompiler {
    & $compiler /nologo /codepage:65001 /platform:x64 /optimize+ /debug- /target:winexe /r:System.Windows.Forms.dll /r:System.Drawing.dll "/win32manifest:$PSScriptRoot\desktop.manifest" "/win32icon:$root\assets\lite.ico" @args "$PSScriptRoot\Product.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Windows compilation failed.' }
}

$hostSources = @('/r:System.Web.Extensions.dll', '/r:System.Runtime.Serialization.dll',
    "/r:$portable\Microsoft.Web.WebView2.Core.dll", "/r:$portable\Microsoft.Web.WebView2.WinForms.dll",
    "/resource:$out\index.html,index.html", "$PSScriptRoot\MainWindow.cs", "$PSScriptRoot\Bridge.cs")
$setupSources = @('/r:System.IO.Compression.dll', '/r:Microsoft.CSharp.dll', "$PSScriptRoot\Setup.cs")
Copy-Item -LiteralPath "$out\meter.exe", "$root\LICENSE", "$root\THIRD_PARTY_NOTICES.md" -Destination $portable
Invoke-LiteCompiler "/out:$portable\QuotaLensLite.exe" @hostSources

# Explicit inventory keeps unrelated local files and test artifacts out of both packages.
$files = @($entries.Keys) + @('QuotaLensLite.exe', 'meter.exe', 'LICENSE', 'THIRD_PARTY_NOTICES.md')
$files = @($files | Sort-Object)
$zip = [IO.Compression.ZipArchive]::new([IO.File]::Create($archive), [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($name in $files) {
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $portable $name), $name)
    }
} finally { $zip.Dispose() }
Invoke-LiteCompiler "/out:$cache\remove.exe" /define:REMOVER @setupSources
Invoke-LiteCompiler "/out:$installer" "/resource:$archive,portable.zip" "/resource:$cache\remove.exe,remove.exe" @setupSources
if ($Test -or $QA) { . "$PSScriptRoot\checks.ps1" }
Get-FileHash -Algorithm SHA256 -LiteralPath $installer, $archive | Select-Object Hash, @{Name='File';Expression={Split-Path -Leaf $_.Path}}
