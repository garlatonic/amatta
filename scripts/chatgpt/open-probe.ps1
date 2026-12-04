# Launch the listener from its Windows package so the consent dialog uses the probe's identity.
$ErrorActionPreference = 'Stop'
$probeName = 'Amatta.ChatGPTNotificationProbe.Test'
$probe = Get-AppxPackage -Name $probeName
if (!$probe) {
    $artifact = Join-Path $PSScriptRoot '..\..\release\Amatta-ChatGPT-Notification-Probe-x64.msix'
    if (!(Test-Path -LiteralPath $artifact -PathType Leaf)) {
        throw 'Build the test MSIX with scripts/chatgpt/build-probe.ps1 -MakeAppx <path to MakeAppx.exe> first.'
    }
    Write-Host 'Windows will request administrator approval to install the executable test MSIX for all users.'
    $windowsShell = Join-Path $PSHOME 'powershell.exe'
    # UAC can change the working directory. Pass the exact file as a PowerShell single-quoted literal.
    $literal = "'" + (Resolve-Path -LiteralPath $artifact).Path.Replace("'", "''") + "'"
    $install = 'try { Add-AppxPackage -Path ' + $literal + ' -AllowUnsigned -ErrorAction Stop } catch { if ($_.Exception.Message -match ''0x([0-9a-fA-F]{8})'') { exit [Convert]::ToInt32($Matches[1],16) }; exit $_.Exception.HResult }'
    $parameters = '-NoProfile -Command "' + $install + '"'
    $installer = Start-Process -FilePath $windowsShell -ArgumentList $parameters -WindowStyle Hidden -Verb RunAs -PassThru -Wait
    if ($installer.ExitCode -ne 0) { throw ('Windows could not install the test MSIX (0x{0:X8}).' -f $installer.ExitCode) }
    $probe = Get-AppxPackage -Name $probeName
    if (!$probe) { throw 'The test package is not registered for this Windows user.' }
}
$appId = 'shell:AppsFolder\' + $probe.PackageFamilyName + '!Probe'
Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList $appId
