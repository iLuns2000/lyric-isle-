param([string]$Action)

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime

    # Find AsTask(IAsyncOperation<T>) helper
    $g = $null
    foreach ($m in [System.WindowsRuntimeSystemExtensions].GetMethods()) {
        if ($m.Name -eq 'AsTask' -and $m.IsGenericMethod -and $m.GetParameters().Count -eq 1) {
            $pt = $m.GetParameters()[0].ParameterType
            if ($pt.IsGenericType -and $pt.GetGenericTypeDefinition().Name -eq 'IAsyncOperation`1') {
                $g = $m; break
            }
        }
    }
    if (-not $g) { throw "AsTask(IAsyncOperation<T>) not found" }

    function Await($asyncOp, $resultType) {
        $genericMethod = $g.MakeGenericMethod(@($resultType))
        $task = $genericMethod.Invoke($null, @($asyncOp))
        $task.Wait(-1) | Out-Null
        return $task.Result
    }

    # Load SMTC types
    [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null

    # Get session
    $m = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    $s = $m.GetCurrentSession()
    if (-not $s) { exit 1 }

    switch ($Action) {
        'Play'     { Await ($s.TryPlayAsync()) ([bool]) | Out-Null }
        'Pause'    { Await ($s.TryPauseAsync()) ([bool]) | Out-Null }
        'Next'     { Await ($s.TrySkipNextAsync()) ([bool]) | Out-Null }
        'Previous' { Await ($s.TrySkipPreviousAsync()) ([bool]) | Out-Null }
    }
} catch { exit 1 }
