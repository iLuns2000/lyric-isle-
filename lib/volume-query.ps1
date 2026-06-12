[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
public class _MMDeviceEnumerator { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDeviceEnumerator {
    int GetDefaultAudioEndpoint(int dataFlow, int role, [MarshalAs(UnmanagedType.IUnknown)] out object ppEndpoint);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevice {
    int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioEndpointVolume {
    [PreserveSig] int GetMasterVolumeLevelScalar(out float pfLevel);
    [PreserveSig] int GetMute(out int pbMute);
}
'@ -ErrorAction Stop

    $devEnum = New-Object _MMDeviceEnumerator
    $rawDev = $null
    $immDevEnumType = [IMMDeviceEnumerator]
    $hr = $immDevEnumType.InvokeMember('GetDefaultAudioEndpoint',
        [System.Reflection.BindingFlags]::InvokeMethod, $null, $devEnum, @(0, 0, [ref]$rawDev))
    if ($hr -ne 0 -or $rawDev -eq $null) { throw "GetDefaultAudioEndpoint failed, HRESULT=$hr" }

    $immDeviceType = [IMMDevice]
    $aevg = [Guid]"5CDF2C82-841E-4546-9722-0CF74078229A"
    $rawVol = $null
    $hr2 = $immDeviceType.InvokeMember('Activate',
        [System.Reflection.BindingFlags]::InvokeMethod, $null, $rawDev, @($aevg, [uint]7, [IntPtr]::Zero, [ref]$rawVol))
    if ($hr2 -ne 0 -or $rawVol -eq $null) { throw "Activate IAudioEndpointVolume failed, HRESULT=$hr2" }

    $iaevType = [IAudioEndpointVolume]
    $level = 0.0f
    $mute = 0
    $iaevType.InvokeMember('GetMasterVolumeLevelScalar',
        [System.Reflection.BindingFlags]::InvokeMethod, $null, $rawVol, @([ref]$level)) | Out-Null
    $iaevType.InvokeMember('GetMute',
        [System.Reflection.BindingFlags]::InvokeMethod, $null, $rawVol, @([ref]$mute)) | Out-Null

    @{volume=[math]::Round($level*100); muted=($mute -ne 0)} | ConvertTo-Json -Compress | %{ [Console]::Write($_) }
} catch { @{error=$_.Exception.Message} | ConvertTo-Json -Compress | %{ [Console]::Write($_) }
