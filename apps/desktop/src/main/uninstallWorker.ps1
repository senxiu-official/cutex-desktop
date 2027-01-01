$ErrorActionPreference = 'Stop'
$receiptPath = Join-Path $PSScriptRoot 'receipt.json'
$plan = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'plan.json') | ConvertFrom-Json
$lock = [IO.File]::Open((Join-Path $PSScriptRoot 'worker.lock'), 'OpenOrCreate', 'Write', 'None')
$receipt = Get-Content -Raw -Encoding UTF8 -LiteralPath $receiptPath | ConvertFrom-Json

$identitySource = @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public static class CutexRemovalFileId {
    [StructLayout(LayoutKind.Sequential)]
    private struct Info {
        public uint Attributes, CreationLow, CreationHigh, AccessLow, AccessHigh, WriteLow, WriteHigh;
        public uint Volume, SizeHigh, SizeLow, Links, IdHigh, IdLow;
    }

    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security,
        uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle handle, out Info info);

    public static string Get(string path) {
        using (SafeFileHandle handle = CreateFile(path, 0x80, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero)) {
            Info info;
            if (handle.IsInvalid || !GetFileInformationByHandle(handle, out info)) {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            return info.Volume.ToString() + ":" + (((ulong)info.IdHigh << 32) | info.IdLow).ToString();
        }
    }
}
'@

function Save-Receipt {
    $scratch = "$receiptPath.new"
    [IO.File]::WriteAllText($scratch, ($receipt | ConvertTo-Json -Depth 12), [Text.UTF8Encoding]::new($false))
    [IO.File]::Replace($scratch, $receiptPath, [NullString]::Value)
}

function Find-Item([string] $path) {
    try { return Get-Item -Force -LiteralPath $path }
    catch [Management.Automation.ItemNotFoundException] { return $null }
}

function Test-Binding($target) {
    $item = Find-Item $target.path
    if ($null -eq $item) { return $null }
    $parent = $item.PSParentPath
    while ($parent) {
        $ancestor = Get-Item -Force -LiteralPath $parent
        if ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "installationChanged: $($ancestor.FullName)"
        }
        $parent = $ancestor.PSParentPath
    }
    $link = [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
    if ([CutexRemovalFileId]::Get($item.FullName) -ne "$($target.dev):$($target.ino)" -or
        ([DateTimeOffset] $item.CreationTimeUtc).ToUnixTimeMilliseconds() -ne $target.created -or
        $link -ne $target.link -or ($item.PSIsContainer -and -not $link) -ne $target.directory) {
        throw "installationChanged: $($target.path)"
    }
    return $item
}

function Remove-Tree($item) {
    # Directory.Delete without recursion removes a directory reparse point itself.
    if ($item.PSIsContainer) {
        if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            foreach ($child in Get-ChildItem -LiteralPath $item.FullName -Force) { Remove-Tree $child }
        }
        [IO.Directory]::Delete($item.FullName, $false)
    } else {
        if (($item.Attributes -band [IO.FileAttributes]::ReadOnly) -and
            -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            $item.IsReadOnly = $false
        }
        [IO.File]::Delete($item.FullName)
    }
}

try {
    if ($receipt.status -eq 'completed') { return }
    if (-not ('CutexRemovalFileId' -as [type])) { Add-Type -TypeDefinition $identitySource }
    $parentProcess = Get-Process -Id $plan.parentPid -ErrorAction SilentlyContinue
    if ($parentProcess -and ([DateTimeOffset] $parentProcess.StartTime).ToUnixTimeMilliseconds() -eq $plan.parentStart) {
        if (-not $parentProcess.WaitForExit(60000)) { throw 'serviceBusy: TethysUNE still running' }
    }
    if ($plan.backendReceipt) {
        $deadline = [DateTime]::UtcNow.AddMinutes(30)
        do {
            $backend = Get-Content -Raw -Encoding UTF8 -LiteralPath $plan.backendReceipt | ConvertFrom-Json
            if ($backend.status -eq 'completed') { break }
            if ($backend.status -eq 'failed') { throw "backendCleanupFailed: inspect $($plan.backendReceipt) and retry the backend first" }
            if ([DateTime]::UtcNow -ge $deadline) { throw "backendCleanupPending: inspect $($plan.backendReceipt) before retrying desktop cleanup" }
            Start-Sleep -Seconds 1
        } while ($true)
    }
    $base = Test-Binding $plan.base
    $basePrefix = $plan.base.path.TrimEnd('\') + '\'
    foreach ($process in Get-Process -Name cutex,tethys-une -ErrorAction SilentlyContinue) {
        if ($process.Path -and $process.Path.StartsWith($basePrefix, [StringComparison]::OrdinalIgnoreCase)) {
            throw "serviceBusy: TethysUNE is still running from $($process.Path)"
        }
    }
    foreach ($target in $plan.targets) {
        if ($receipt.completed -notcontains $target.path) { $null = Test-Binding $target }
    }
    $registration = if ($plan.registryKey) { Find-Item $plan.registryKey }
    if ($registration -and $registration.GetValue('InstallLocation') -ne $plan.base.path) {
        throw 'installationChanged: registry entry'
    }
    if ($registration) {
        if (-not $plan.registryRetryCommand) { throw 'Missing installer retry command' }
        $stable = Join-Path $plan.base.path 'current'
        $commands = @($plan.registryRetryCommand, ('"' + $stable + '\cutex.exe" --uninstall'), ('"' + $stable + '\tethys-une.exe" --uninstall'))
        if ($commands -notcontains $registration.GetValue('UninstallString')) { throw 'installationChanged: uninstall command' }
        Set-ItemProperty -LiteralPath $plan.registryKey -Name UninstallString -Value $plan.registryRetryCommand
    }
    if ($plan.registryKey -and $plan.loginItems) {
        $runPath = 'Registry::HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run'
        $run = Find-Item $runPath
        $stable = Join-Path $plan.base.path 'current'
        foreach ($login in $plan.loginItems) {
            if (-not $run -or @('Cutex', 'TethysUNE') -notcontains $login.name) { continue }
            if (@(($stable + '\cutex.exe'), ($stable + '\tethys-une.exe')) -notcontains $login.target) { continue }
            $suffix = if ($login.hidden) { ' --start-hidden' } else { '' }
            $expected = '"' + $login.target + '"' + $suffix
            $value = $run.GetValue($login.name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
            if ($value -eq $expected -or ($login.target -notmatch '\s' -and $value -eq ($login.target + $suffix))) {
                Remove-ItemProperty -LiteralPath $runPath -Name $login.name
            }
        }
    }
    foreach ($target in $plan.targets) {
        if ($receipt.completed -contains $target.path) { continue }
        $item = Test-Binding $target
        if ($item) { Remove-Tree $item }
        $receipt.completed += $target.path
        Save-Receipt
    }
    if ($base -and -not @(Get-ChildItem -LiteralPath $base.FullName -Force).Count) {
        [IO.Directory]::Delete($base.FullName, $false)
    }
    if ($registration) {
        $registration = Find-Item $plan.registryKey
        if ($registration -and ($registration.GetValue('InstallLocation') -ne $plan.base.path -or
            $registration.GetValue('UninstallString') -ne $plan.registryRetryCommand)) { throw 'installationChanged: registry entry' }
        if ($registration) { Remove-Item -LiteralPath $plan.registryKey }
    }
    $receipt.status = 'completed'
    $receipt.failure = $null
    Save-Receipt
} catch {
    $receipt.status = 'failed'
    $detail = $_.Exception.Message
    $code = if ($detail -match '^(backendCleanupPending|backendCleanupFailed):') { $Matches[1] } else { 'cleanupFailed' }
    $receipt.failure = @{ code = $code; detail = $detail }
    Save-Receipt
    exit 1
} finally {
    $lock.Dispose()
}
