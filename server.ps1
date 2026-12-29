$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$site = Join-Path $root 'site'
$incoming = Join-Path $root 'incoming'
$backups = Join-Path $root 'backups'
foreach ($dir in @($site, $incoming, $backups)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
$types = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.json'='application/json'; '.webmanifest'='application/manifest+json'; '.png'='image/png'; '.jpg'='image/jpeg'; '.webp'='image/webp'; '.svg'='image/svg+xml'; '.txt'='text/plain; charset=utf-8'; '.xml'='application/xml'; '.ico'='image/x-icon' }
function Update-Site {
    if (!(Test-Path (Join-Path $incoming 'READY')) -or !(Test-Path (Join-Path $incoming 'index.html'))) { return }
    $stage = Join-Path $root ('stage-' + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Path $stage | Out-Null
        Get-ChildItem -LiteralPath $incoming -Force | Where-Object Name -ne 'READY' | Copy-Item -Destination $stage -Recurse -Force
        if (!(Test-Path (Join-Path $stage 'index.html'))) { throw 'Нет index.html' }
        $backup = Join-Path $backups ([DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fff'))
        Move-Item -LiteralPath $site -Destination $backup
        try { Move-Item -LiteralPath $stage -Destination $site } catch { Move-Item -LiteralPath $backup -Destination $site; throw }
        Remove-Item -LiteralPath (Join-Path $incoming 'READY')
        Write-Host "Обновлено. Предыдущая версия: $backup"
    } catch { Write-Warning "Обновление не применено: $_" }
}
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add('http://localhost:8080/')
$listener.Start()
Write-Host 'Сайт: http://localhost:8080/ (только этот ПК). Для остановки Ctrl+C.'
$pending = $listener.GetContextAsync()
try {
    while ($listener.IsListening) {
        Update-Site
        if (!$pending.Wait(2000)) { continue }
        $ctx = $pending.Result
        try {
            $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
            if (!$path) { $path = 'index.html' }
            $full = [IO.Path]::GetFullPath((Join-Path $site $path.Replace('/', '\')))
            $base = [IO.Path]::GetFullPath($site).TrimEnd('\') + '\'
            $ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
            if (!$full.StartsWith($base, [StringComparison]::OrdinalIgnoreCase) -or !$types.ContainsKey($ext) -or !(Test-Path -LiteralPath $full -PathType Leaf)) {
                $ctx.Response.StatusCode = 404
            } elseif ($ctx.Request.HttpMethod -notin @('GET','HEAD')) {
                $ctx.Response.StatusCode = 405
            } else {
                $ctx.Response.ContentType = $types[$ext]
                $ctx.Response.Headers['X-Content-Type-Options'] = 'nosniff'
                $ctx.Response.Headers['Cache-Control'] = 'no-cache'
                $bytes = [IO.File]::ReadAllBytes($full)
                $ctx.Response.ContentLength64 = $bytes.Length
                if ($ctx.Request.HttpMethod -eq 'GET') { $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length) }
            }
        } catch { Write-Warning "Ошибка запроса: $_" }
        finally { $ctx.Response.Close() }
        $pending = $listener.GetContextAsync()
    }
} finally { $listener.Stop(); $listener.Close() }
