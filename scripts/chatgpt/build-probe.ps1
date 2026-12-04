# Build the unpacked x64 development package. Register it separately on the test PC.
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
