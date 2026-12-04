# Specify the Windows SDK MakeAppx.exe to also build the Windows 11 test MSIX.
param([string]$MakeAppx)
$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
$metadata = Join-Path $env:SystemRoot 'System32\WinMetadata'
$output = Join-Path $PSScriptRoot '..\..\release\chatgpt-notification-probe'
$null = New-Item -ItemType Directory -Force -Path $output
$references = @(
    (Join-Path $framework 'System.Runtime.dll')
    (Join-Path $framework 'System.Runtime.InteropServices.WindowsRuntime.dll')
    (Join-Path $framework 'System.Runtime.WindowsRuntime.dll')
    (Join-Path $metadata 'Windows.Foundation.winmd')
    (Join-Path $metadata 'Windows.ApplicationModel.winmd')
    (Join-Path $metadata 'Windows.UI.winmd')
)
$options = $references | ForEach-Object { '/reference:' + $_ }
& (Join-Path $framework 'csc.exe') /nologo /codepage:65001 /target:winexe /platform:x64 $options "/out:$output\NotificationProbe.exe" (Join-Path $PSScriptRoot 'NotificationProbe.cs')
if ($LASTEXITCODE -ne 0) { throw "Compiler exited with code $LASTEXITCODE" }

Add-Type -AssemblyName System.Drawing
$icon = New-Object System.Drawing.Icon (Join-Path $PSScriptRoot '..\..\src\main\amatta.ico')
try {
    $image = $icon.ToBitmap()
    try {
        foreach ($size in 44, 50, 150) {
            $logo = New-Object System.Drawing.Bitmap $image, $size, $size
            try { $logo.Save((Join-Path $output "Logo$size.png"), [System.Drawing.Imaging.ImageFormat]::Png) }
            finally { $logo.Dispose() }
        }
    } finally { $image.Dispose() }
} finally { $icon.Dispose() }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'AppxManifest.xml') -Destination $output -Force
$packageFiles = 'AppxManifest.xml', 'NotificationProbe.exe', 'Logo44.png', 'Logo50.png', 'Logo150.png' |
    ForEach-Object { Join-Path $output $_ }
$archive = Join-Path (Split-Path $output) 'Amatta-ChatGPT-Notification-Probe-x64.zip'
Compress-Archive -LiteralPath $packageFiles -DestinationPath $archive -Force
Write-Output (Resolve-Path -LiteralPath $archive).Path
if ($MakeAppx) {
    $packager = (Get-Item -LiteralPath $MakeAppx -ErrorAction Stop).FullName
    $buildDir = Split-Path $output
    $testManifest = Join-Path $buildDir 'chatgpt-test-manifest.xml'
    [xml]$xml = Get-Content -LiteralPath (Join-Path $output 'AppxManifest.xml') -Encoding UTF8 -Raw
    $xml.Package.Identity.SetAttribute('Name', 'Amatta.ChatGPTNotificationProbe.Test')
    $xml.Package.Identity.SetAttribute('Publisher', 'CN=Amatta, OID.2.25.311729368913984317654407730594956997722=1')
    $xml.Save($testManifest)
    $mapping = Join-Path $buildDir 'chatgpt-test-files.txt'
    $files = foreach ($path in $packageFiles) {
        $name = Split-Path -Leaf $path
        if ($name -eq 'AppxManifest.xml') { $path = $testManifest }
        '"{0}" "{1}"' -f (Resolve-Path -LiteralPath $path).Path, $name
    }
    Set-Content -LiteralPath $mapping -Encoding UTF8 -Value (@('[Files]') + $files)
    $msix = Join-Path $buildDir 'Amatta-ChatGPT-Notification-Probe-x64.msix'
    & $packager pack /f $mapping /p $msix /o
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx exited with code $LASTEXITCODE" }
    Write-Output (Resolve-Path -LiteralPath $msix).Path
}
