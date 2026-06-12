[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime

    # Find AsTask(IAsyncOperation<T>) – the generic helper that converts WinRT async to Task<T>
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

    # Load WinRT SMTC types
    [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
    [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null

    # Get session
    $m = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    $s = $m.GetCurrentSession()
    if (-not $s) { [Console]::Write('null'); exit 0 }

    # Get media properties (hardcode result type – __ComObject reflection doesn't expose WinRT generics)
    $asyncOp = $s.TryGetMediaPropertiesAsync()
    $p = Await $asyncOp ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])

    $tl = $s.GetTimelineProperties(); $pb = $s.GetPlaybackInfo()
    $pos = 0; $dur = 0; $st = 'Unknown'
    try { $pos = [math]::Round([double]$tl.Position.TotalSeconds, 2) } catch {}
    try { $dur = [math]::Round([double]$tl.EndTime.TotalSeconds, 2) } catch {}
    try { $st = $pb.PlaybackStatus.ToString() } catch {}

    @{title=[string]$p.Title;artist=[string]$p.Artist;album=[string]$p.AlbumTitle;status=$st;position=$pos;duration=$dur} | ConvertTo-Json -Compress | %{ [Console]::Write($_) }
} catch { @{error=$_.Exception.Message} | ConvertTo-Json -Compress | %{ [Console]::Write($_) } }