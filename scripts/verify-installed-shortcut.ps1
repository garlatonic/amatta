[CmdletBinding()]
param(
    [string]$ShortcutPath = (Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::Programs)) 'Amatta.lnk'),
    [string]$ExpectedExecutable
)

$ErrorActionPreference = 'Stop'
# These published IDs let the installed shortcut be checked without Node.js or the source tree.
$expectedAppId = 'io.github.garlatonic.amatta'
$expectedActivator = [guid]'{AC3F809A-1632-4F29-855B-F882DE466EC1}'

if (-not (Test-Path -LiteralPath $ShortcutPath -PathType Leaf)) {
    throw "시작 메뉴 바로가기를 찾을 수 없습니다. Amatta 설치 위치를 확인하세요. $ShortcutPath"
}
$file = Get-Item -LiteralPath $ShortcutPath
if ($file.Extension -ine '.lnk') { throw "Windows 바로가기(.lnk)를 지정하세요. $ShortcutPath" }

$shell = $folder = $link = $null
try {
    $shell = New-Object -ComObject Shell.Application
    $folder = $shell.NameSpace([string]$file.DirectoryName)
    if ($null -eq $folder) { throw "바로가기 폴더를 열 수 없습니다. $($file.DirectoryName)" }
    $link = $folder.ParseName([string]$file.Name)
    if ($null -eq $link) { throw "바로가기를 읽을 수 없습니다. $($file.FullName)" }
    $target = [string]$link.ExtendedProperty('System.Link.TargetParsingPath')
    $appId = [string]$link.ExtendedProperty('System.AppUserModel.ID')
    $toast = [string]$link.ExtendedProperty('System.AppUserModel.ToastActivatorCLSID')
} finally {
    foreach ($comObject in @($link, $folder, $shell)) {
        if ($null -ne $comObject) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($comObject) }
    }
}

if ([IO.Path]::GetFileName($target) -ine 'Amatta.exe' -or -not (Test-Path -LiteralPath $target -PathType Leaf)) {
    throw "바로가기 대상에서 Amatta.exe를 찾을 수 없습니다. 대상 [$target]"
}
if ($ExpectedExecutable) {
    $expected = (Get-Item -LiteralPath $ExpectedExecutable).FullName
    if ($expected -ine (Get-Item -LiteralPath $target).FullName) {
        throw "설치 파일 경로가 다릅니다. 예상 [$expected] 실제 [$target]"
    }
}
if ($appId -cne $expectedAppId) {
    throw "시작 메뉴의 앱 ID가 다릅니다. 예상 [$expectedAppId] 실제 [$appId]"
}
$activator = [guid]::Empty
if (-not [guid]::TryParse($toast, [ref]$activator) -or $activator -ne $expectedActivator) {
    throw "알림 클릭 식별자를 확인하세요. 설치한 Amatta를 한 번 실행한 뒤 확인합니다. 예상 [$expectedActivator] 실제 [$toast]"
}
[pscustomobject]@{
    ShortcutPath = $file.FullName
    Target = $target
    AppUserModelId = $appId
    ToastActivatorCLSID = $activator.ToString('B').ToUpperInvariant()
}
