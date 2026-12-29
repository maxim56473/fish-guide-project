$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

$root = $PSScriptRoot
$logs = Join-Path $root 'logs'
$run = Join-Path $root 'run'
foreach ($dir in @($logs, $run, (Join-Path $root 'incoming'), (Join-Path $root 'backups'))) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
}
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Stop-Saved {
    Get-ChildItem -LiteralPath $run -Filter '*.pid' -ErrorAction SilentlyContinue | ForEach-Object {
        $raw = Get-Content -LiteralPath $_.FullName -Raw -ErrorAction SilentlyContinue
        if ($raw -match '\d+') {
            $proc = Get-Process -Id ([int]$Matches[0]) -ErrorAction SilentlyContinue
            if ($proc) { try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { } }
        }
        Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
    }
}

function Find-Python {
    $py = Get-Command 'py' -ErrorAction SilentlyContinue
    if ($py) {
        $ver = & $py.Source -3 -c "import sys; print(sys.version_info[0], sys.version_info[1])" 2>$null
        if ($LASTEXITCODE -eq 0 -and "$ver" -match '^3\s+(8|9|1\d)$') {
            return @{ Exe = $py.Source; Prefix = @('-3') }
        }
    }
    foreach ($name in @('python', 'python3')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source -notmatch 'WindowsApps') {
            $ver = & $cmd.Source -c "import sys; print(sys.version_info[0], sys.version_info[1])" 2>$null
            if ($LASTEXITCODE -eq 0 -and "$ver" -match '^3\s+(8|9|1\d)$') {
                return @{ Exe = $cmd.Source; Prefix = @() }
            }
        }
    }
    return $null
}

function Ensure-Cloudflared {
    $cmd = Get-Command 'cloudflared' -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    throw 'cloudflared не найден в PATH. Установите его по официальной инструкции Cloudflare и повторите запуск.'
}

$server = $null
$tunnel = $null
$botProcess = $null
$exitCode = 0

try {
    Stop-Saved
    if (!(Test-Path -LiteralPath (Join-Path $root 'site\index.html'))) { throw 'Нет site\index.html. Скопируйте папку целиком.' }
    if (!(Test-Path -LiteralPath (Join-Path $root 'bot.py'))) { throw 'Нет bot.py. Скопируйте папку целиком.' }
    if (!(Test-Path -LiteralPath (Join-Path $root 'bot_token.txt'))) { throw 'Нет bot_token.txt с токеном бота.' }

    $pyInfo = Find-Python
    if (!$pyInfo) { throw 'Python 3.8 или новее не найден. Установите Python и добавьте его в PATH.' }
    $cloudflared = Ensure-Cloudflared

    Write-Host 'Запуск локального сайта...'
    $server = Start-Process powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + (Join-Path $root 'server.ps1') + '"')) -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logs 'server.log') -RedirectStandardError (Join-Path $logs 'server.err.log') -PassThru
    Set-Content -LiteralPath (Join-Path $run 'server.pid') -Value $server.Id -Encoding Ascii
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        if ($server.HasExited) { throw 'Локальный сервер завершился. Возможно, порт 8080 занят другой программой.' }
        try {
            $r = Invoke-WebRequest -UseBasicParsing 'http://localhost:8080/' -TimeoutSec 2
            if ($r.StatusCode -eq 200) { $ready = $true; break }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    if (!$ready) { throw 'Локальный сервер не отвечает на http://localhost:8080/.' }

    Write-Host 'Запуск туннеля Cloudflare...'
    $tunnelOut = Join-Path $logs 'tunnel.log'
    $tunnelErr = Join-Path $logs 'tunnel.err.log'
    foreach ($file in @($tunnelOut, $tunnelErr)) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
    }
    $tunnel = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel', '--url', 'http://localhost:8080', '--http-host-header', 'localhost:8080', '--no-autoupdate') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $tunnelOut -RedirectStandardError $tunnelErr -PassThru
    Set-Content -LiteralPath (Join-Path $run 'tunnel.pid') -Value $tunnel.Id -Encoding Ascii

    $url = ''
    for ($i = 0; $i -lt 90; $i++) {
        if ($tunnel.HasExited) { throw 'Туннель Cloudflare завершился. Смотрите logs\tunnel.err.log.' }
        foreach ($file in @($tunnelOut, $tunnelErr)) {
            if (!$url -and (Test-Path -LiteralPath $file)) {
                $text = Get-Content -LiteralPath $file -Raw -ErrorAction SilentlyContinue
                if ($text) {
                    $match = [regex]::Match([string]$text, 'https://[a-z0-9-]+\.trycloudflare\.com')
                    if ($match.Success) { $url = $match.Value }
                }
            }
        }
        if ($url) { break }
        Start-Sleep -Milliseconds 500
    }
    if (!$url) { throw 'Не удалось получить адрес туннеля за 45 секунд. Проверьте интернет и logs\tunnel.err.log.' }
    [IO.File]::WriteAllText((Join-Path $root 'site_url.txt'), $url, $utf8)
    $env:FISHGUIDE_SITE_URL = $url

    $public = $false
    for ($i = 0; $i -lt 10; $i++) {
        try {
            $pr = Invoke-WebRequest -UseBasicParsing ($url + '/') -TimeoutSec 10
            if ($pr.StatusCode -eq 200) { $public = $true; break }
        } catch { }
        Start-Sleep -Seconds 1
    }

    Write-Host 'Запуск бота MAX...'
    $botOut = Join-Path $logs 'bot.log'
    $botErr = Join-Path $logs 'bot.err.log'
    foreach ($file in @($botOut, $botErr)) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
    }
    $botArgs = @()
    if ($pyInfo.Prefix) { $botArgs += $pyInfo.Prefix }
    $botArgs += 'bot.py'
    $botProcess = Start-Process -FilePath $pyInfo.Exe -ArgumentList $botArgs -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $botOut -RedirectStandardError $botErr -PassThru
    Set-Content -LiteralPath (Join-Path $run 'bot.pid') -Value $botProcess.Id -Encoding Ascii
    Start-Sleep -Seconds 4
    if ($botProcess.HasExited) {
        $errText = ''
        if (Test-Path -LiteralPath $botErr) { $errText = (Get-Content -LiteralPath $botErr -Raw -ErrorAction SilentlyContinue) }
        if ($errText) { $errText = ' ' + $errText.Trim() }
        throw ('Бот завершился при запуске.' + $errText + ' Смотрите logs\bot.log и logs\bot.err.log.')
    }

    Write-Host ''
    Write-Host '=================================================='
    Write-Host '  Рыбный гид запущен'
    Write-Host '=================================================='
    Write-Host ('  Сайт:     ' + $url)
    Write-Host '  Локально: http://localhost:8080/'
    Write-Host '  Бот MAX:  @se1000001851_bot'
    if (!$public) {
        Write-Host '  Внимание: публичный адрес пока не ответил. Проверьте интернет.'
    }
    if (Test-Path -LiteralPath (Join-Path $root 'owner-pair-code.txt')) {
        $pairCode = (Get-Content -LiteralPath (Join-Path $root 'owner-pair-code.txt') -Raw).Trim()
        Write-Host ''
        Write-Host '  Привязка создателя (один раз): отправьте боту в MAX'
        Write-Host ('  /owner ' + $pairCode)
    }
    Write-Host ''
    Write-Host '  Не закрывайте это окно, пока сайт и бот нужны.'
    Write-Host '  Остановка: Ctrl+C в этом окне или STOP.bat.'
    Write-Host '  Логи: папка logs.'
    Write-Host '=================================================='

    while ($true) {
        Start-Sleep -Seconds 2
        if ($server.HasExited) {
            $exitCode = 1
            Write-Host 'Локальный сервер остановился. Смотрите logs\server.err.log.'
            break
        }
        if ($tunnel.HasExited) {
            $exitCode = 1
            Write-Host 'Туннель остановился. Смотрите logs\tunnel.err.log.'
            break
        }
        if ($botProcess.HasExited) {
            $exitCode = 1
            Write-Host 'Бот остановился. Смотрите logs\bot.err.log и logs\bot.log.'
            if (Test-Path -LiteralPath $botErr) {
                Get-Content -LiteralPath $botErr -Tail 5 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host ('  ' + $_) }
            }
            break
        }
    }
} catch {
    $exitCode = 1
    Write-Host ('Ошибка: ' + $_.Exception.Message)
    Write-Host ('Строка: ' + $_.InvocationInfo.ScriptLineNumber)
} finally {
    foreach ($proc in @($botProcess, $tunnel, $server)) {
        if ($proc -and !$proc.HasExited) {
            try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
    Get-ChildItem -LiteralPath $run -Filter '*.pid' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}
exit $exitCode
