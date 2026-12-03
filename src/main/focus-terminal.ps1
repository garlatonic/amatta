param(
    [Parameter(Mandatory=$true)][Guid]$SessionId,
    [Parameter(Mandatory=$true)][ValidateSet('full','allow-short')][string]$TitleMode
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class AmattaTerminalWindow {
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int mode);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@

$idText = $SessionId.ToString('D')
$tokens = [regex]::Escape($idText)
if ($TitleMode -eq 'allow-short') {
    $tokens += '|' + [regex]::Escape($idText.Substring(0,29) + '...')
}
$titlePattern = '(?<![\w.-])(?:' + $tokens + ')(?![\w.-])'
$element = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]
$terminalClass = New-Object Windows.Automation.PropertyCondition $element::ClassNameProperty, 'CASCADIA_HOSTING_WINDOW_CLASS'
$consoleClass = New-Object Windows.Automation.PropertyCondition $element::ClassNameProperty, 'ConsoleWindowClass'
$hosts = New-Object Windows.Automation.OrCondition $terminalClass, $consoleClass
$tabItem = New-Object Windows.Automation.PropertyCondition $element::ControlTypeProperty, ([Windows.Automation.ControlType]::TabItem)
$targets = @(
    foreach ($window in $element::RootElement.FindAll($scope::Children, $hosts)) {
        try {
            if ($window.Current.ClassName -eq 'CASCADIA_HOSTING_WINDOW_CLASS') {
                $tabs = $window.FindAll($scope::Descendants, $tabItem)
                if ($tabs.Count -gt 0) {
                    foreach ($tab in $tabs) {
                        if ($tab.Current.Name -match $titlePattern) { @{ Window=$window; Tab=$tab } }
                    }
                    continue
                }
            }
            if ($window.Current.Name -match $titlePattern) { @{ Window=$window; Tab=$null } }
        } catch [Windows.Automation.ElementNotAvailableException] { continue }
    }
)
if ($targets.Count -eq 0) { 'not-found'; return }
if ($targets.Count -gt 1) { 'ambiguous'; return }

$target = $targets[0]
$label = if ($target.Tab) { $target.Tab } else { $target.Window }
if ($label.Current.Name -notmatch $titlePattern) { 'not-found'; return }
$handle = [IntPtr]$target.Window.Current.NativeWindowHandle
if ([AmattaTerminalWindow]::IsIconic($handle)) {
    [void][AmattaTerminalWindow]::ShowWindowAsync($handle, 9)
    for ($i=0; $i -lt 15 -and [AmattaTerminalWindow]::IsIconic($handle); $i++) { Start-Sleep -Milliseconds 30 }
}
[void][AmattaTerminalWindow]::SetForegroundWindow($handle)
for ($i=0; $i -lt 15 -and [AmattaTerminalWindow]::GetForegroundWindow() -ne $handle; $i++) { Start-Sleep -Milliseconds 30 }
if ([AmattaTerminalWindow]::GetForegroundWindow() -ne $handle) { 'blocked'; return }
if ($target.Tab) {
    $selection = $target.Tab.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
    $selection.Select()
    for ($i=0; $i -lt 10 -and !$selection.Current.IsSelected; $i++) { Start-Sleep -Milliseconds 30 }
    if (!$selection.Current.IsSelected) { 'blocked'; return }
}
if ($label.Current.Name -match $titlePattern -and [AmattaTerminalWindow]::GetForegroundWindow() -eq $handle) {
    'focused'
} else { 'blocked' }
