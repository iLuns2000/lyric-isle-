[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "[1] Loading System.Runtime.WindowsRuntime..."
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    Write-Host "[1] OK"
} catch {
    Write-Host "[1] FAILED: $($_.Exception.Message)"
    exit 1
}

Write-Host "[2] Creating async helper..."
try {
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
      $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
    if ($null -eq $asTaskGeneric) { throw "AsTask generic method not found" }
    Write-Host "[2] OK"
} catch {
    Write-Host "[2] FAILED: $($_.Exception.Message)"
    exit 1
}

Write-Host "[3] Loading SMTC WinRT type..."
try {
    [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
    Write-Host "[3] OK"
} catch {
    Write-Host "[3] FAILED: $($_.Exception.Message)"
    Write-Host "    This usually means Windows version doesn't support SMTC WinRT (need 1809+)"
    exit 1
}

function Await($task, $type) {
    $t = $asTaskGeneric.MakeGenericMethod($type)
    $n = $t.Invoke($null, @($task))
    $n.Wait(-1) | Out-Null
    return $n.Result
}

Write-Host "[4] Requesting SessionManager..."
try {
    $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) `
      ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    if ($null -eq $mgr) { throw "Manager is null" }
    Write-Host "[4] OK"
} catch {
    Write-Host "[4] FAILED: $($_.Exception.Message)"
    exit 1
}

Write-Host "[5] Listing all sessions..."
try {
    $allSessions = $mgr.GetSessions()
    Write-Host "[5] Found $($allSessions.Count) session(s)"
    foreach ($session in $allSessions) {
        try {
            $appId = $session.SourceAppUserModelId
            $pb = $session.GetPlaybackInfo()
            $status = 'Unknown'
            try { $status = $pb.PlaybackStatus.ToString() } catch {}
            Write-Host "    - App: $appId | Status: $status"
        } catch {
            Write-Host "    - (error reading session: $($_.Exception.Message))"
        }
    }
} catch {
    Write-Host "[5] FAILED: $($_.Exception.Message)"
}

Write-Host "[6] GetCurrentSession()..."
try {
    $s = $mgr.GetCurrentSession()
    if ($null -eq $s) {
        Write-Host "[6] Result: NULL (no default session)"
    } else {
        $appId = $s.SourceAppUserModelId
        Write-Host "[6] OK - App: $appId"
    }
} catch {
    Write-Host "[6] FAILED: $($_.Exception.Message)"
}