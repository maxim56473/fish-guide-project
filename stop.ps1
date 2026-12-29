$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

$root = $PSScriptRoot
$run = Join-Path $root 'run'
$stopped = 0
if (Test-Path -LiteralPath $run) {
    Get-ChildItem -LiteralPath $run -Filter '*.pid' | ForEach-Object {
        $raw = Get-Content -LiteralPath $_.FullName -Raw
        if ($raw -match '\d+') {
            $proc = Get-Process -Id ([int]$Matches[0]) -ErrorAction SilentlyContinue
            if ($proc) {
                Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
                $stopped++
            }
        }
        Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
    }
}
Write-Host ('Остановлено процессов: ' + $stopped)
