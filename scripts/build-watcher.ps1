$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'watcher\FlowlineWatcher.cs'
$out = Join-Path $root 'watcher\flowline-watcher.exe'
$fw = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $fw 'csc.exe'

if (-not (Test-Path $csc)) {
  throw "Could not find .NET Framework csc.exe at $csc"
}

$refs = @(
  "/r:$fw\WPF\UIAutomationClient.dll",
  "/r:$fw\WPF\UIAutomationTypes.dll",
  "/r:$fw\WPF\WindowsBase.dll",
  "/r:$fw\System.Web.Extensions.dll"
)

& $csc /nologo /optimize+ /platform:x64 /target:exe "/out:$out" @refs $src
if ($LASTEXITCODE -ne 0) {
  throw "csc.exe failed with exit code $LASTEXITCODE"
}

Write-Host "Built $out"
