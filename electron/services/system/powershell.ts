import path from 'node:path';
import { execFile } from 'node:child_process';
import { assertPowerShellQuery, type PowerShellQueryId } from '../../security/validators.js';

export interface PowerShellQueryResult<T = unknown> {
  ok: boolean;
  data: T | null;
  code?: 'WINDOWS_ONLY' | 'TIMEOUT' | 'EXEC_FAILED' | 'INVALID_JSON' | 'EMPTY_OUTPUT' | 'CANCELLED';
  message?: string;
}

export interface PowerShellQueryOptions {
  signal?: AbortSignal;
  powershellPath?: string;
}

export function resolveWindowsPowerShellPath(systemRoot = process.env.SystemRoot): string {
  const root = (systemRoot && systemRoot.trim()) || 'C:\\Windows';
  const safeRoot = /^[a-zA-Z]:\\(?:[a-zA-Z0-9._() -]+\\?)*$/.test(root)
    ? root
    : 'C:\\Windows';
  return path.win32.join(safeRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

const DEFAULT_TIMEOUT_MS = 8000;
const MAX_OUTPUT_BYTES = 1024 * 1024; // 1 MiB default safety ceiling
const MAX_CEILING_BYTES = 4 * 1024 * 1024; // 4 MiB hard ceiling for large process lists

const HARDWARE_PROFILE_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]

$osInfo = $null
try {
  $os = Get-CimInstance -ClassName Win32_OperatingSystem
  $ntVer = $null
  try {
    $ntVer = Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
  } catch {
    $warnings.Add('Windows registry DisplayVersion lookup unavailable.')
  }
  $build = if ($os.BuildNumber) { [string]$os.BuildNumber } else { $null }
  if ($build -and $ntVer -and $null -ne $ntVer.UBR) {
    $build = "$build.$($ntVer.UBR)"
  }
  $displayVer = $null
  if ($ntVer -and $ntVer.DisplayVersion) {
    $displayVer = [string]$ntVer.DisplayVersion
  } elseif ($ntVer -and $ntVer.ReleaseId) {
    $displayVer = [string]$ntVer.ReleaseId
  }
  $osInfo = [ordered]@{
    caption = $os.Caption
    version = $os.Version
    displayVersion = $displayVer
    buildNumber = $build
    architecture = $os.OSArchitecture
    totalVisibleMemoryBytes = if ($os.TotalVisibleMemorySize) { [int64]$os.TotalVisibleMemorySize * 1024 } else { $null }
  }
} catch {
  $warnings.Add("OS query failed: $($_.Exception.Message)")
}

$deviceInfo = [ordered]@{
  manufacturer = $null
  model = $null
  systemType = $null
  totalPhysicalMemoryBytes = $null
  biosVendor = $null
  biosVersion = $null
}
try {
  $cs = Get-CimInstance -ClassName Win32_ComputerSystem
  $deviceInfo.manufacturer = $cs.Manufacturer
  $deviceInfo.model = $cs.Model
  $deviceInfo.systemType = $cs.SystemType
  if ($cs.TotalPhysicalMemory) {
    $deviceInfo.totalPhysicalMemoryBytes = [int64]$cs.TotalPhysicalMemory
  }
} catch {
  $warnings.Add("ComputerSystem query failed: $($_.Exception.Message)")
}

try {
  $bios = Get-CimInstance -ClassName Win32_BIOS
  $deviceInfo.biosVendor = $bios.Manufacturer
  $deviceInfo.biosVersion = $bios.SMBIOSBIOSVersion
} catch {
  $warnings.Add("BIOS query failed: $($_.Exception.Message)")
}

$cpuInfo = $null
try {
  $cpus = @(Get-CimInstance -ClassName Win32_Processor)
  if ($cpus.Count -gt 0) {
    $physSum = 0
    $logSum = 0
    $hasPhys = $false
    $hasLog = $false
    foreach ($c in $cpus) {
      if ($null -ne $c.NumberOfCores) { $physSum += [int]$c.NumberOfCores; $hasPhys = $true }
      if ($null -ne $c.NumberOfLogicalProcessors) { $logSum += [int]$c.NumberOfLogicalProcessors; $hasLog = $true }
    }
    $first = $cpus[0]
    $cpuInfo = [ordered]@{
      model = $first.Name
      manufacturer = $first.Manufacturer
      physicalCores = if ($hasPhys) { $physSum } else { $null }
      logicalCores = if ($hasLog) { $logSum } else { $null }
      maxClockMhz = if ($first.MaxClockSpeed) { [int]$first.MaxClockSpeed } else { $null }
    }
  }
} catch {
  $warnings.Add("Processor query failed: $($_.Exception.Message)")
}

$memoryInfo = [ordered]@{
  slotCount = $null
  speedMhz = $null
}
try {
  $dimms = @(Get-CimInstance -ClassName Win32_PhysicalMemory)
  $memoryInfo.slotCount = $dimms.Count
  foreach ($d in $dimms) {
    if ($d.ConfiguredClockSpeed -and [int]$d.ConfiguredClockSpeed -gt 0) {
      $memoryInfo.speedMhz = [int]$d.ConfiguredClockSpeed
      break
    } elseif ($d.Speed -and [int]$d.Speed -gt 0) {
      $memoryInfo.speedMhz = [int]$d.Speed
      break
    }
  }
} catch {
  $warnings.Add("PhysicalMemory query failed: $($_.Exception.Message)")
}

$gpus = @()
try {
  $gpuRows = @(Get-CimInstance -ClassName Win32_VideoController)
  $gpus = @($gpuRows | ForEach-Object {
    [ordered]@{
      name = $_.Name
      vendor = $_.AdapterCompatibility
      driverVersion = $_.DriverVersion
      vramBytes = if ($_.AdapterRAM -and [int64]$_.AdapterRAM -gt 0) { [int64]$_.AdapterRAM } else { $null }
      status = $_.Status
    }
  })
} catch {
  $warnings.Add("VideoController query failed: $($_.Exception.Message)")
}

$storageDevices = @()
try {
  $diskRows = @(Get-CimInstance -ClassName Win32_DiskDrive)
  $storageDevices = @($diskRows | ForEach-Object {
    [ordered]@{
      name = $_.Caption
      model = $_.Model
      interfaceType = $_.InterfaceType
      mediaType = $_.MediaType
      sizeBytes = if ($_.Size) { [int64]$_.Size } else { $null }
    }
  })
} catch {
  $warnings.Add("DiskDrive query failed: $($_.Exception.Message)")
}

$storageVolumes = @()
try {
  $volRows = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DriveType=3")
  $storageVolumes = @($volRows | ForEach-Object {
    [ordered]@{
      mount = $_.DeviceID
      label = $_.VolumeName
      fileSystem = $_.FileSystem
      totalBytes = if ($_.Size) { [int64]$_.Size } else { $null }
      freeBytes = if ($null -ne $_.FreeSpace) { [int64]$_.FreeSpace } else { $null }
    }
  })
} catch {
  $warnings.Add("LogicalDisk query failed: $($_.Exception.Message)")
}

[ordered]@{
  os = $osInfo
  device = $deviceInfo
  cpu = $cpuInfo
  memory = $memoryInfo
  gpus = $gpus
  storageDevices = $storageDevices
  storageVolumes = $storageVolumes
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

const PROCESS_LIST_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]
$cimByPid = @{}
try {
  $cimRows = Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, ExecutablePath, CreationDate
  foreach ($c in $cimRows) {
    $cimByPid[[int]$c.ProcessId] = $c
  }
} catch {
  $warnings.Add("Win32_Process metadata fallback active: $($_.Exception.Message)")
}

$rows = New-Object System.Collections.Generic.List[object]
foreach ($proc in Get-Process) {
  try {
    $procId = [int]$proc.Id
    $procName = [string]$proc.ProcessName
    $cim = $cimByPid[$procId]
    $parentPid = if ($null -ne $cim -and $null -ne $cim.ParentProcessId) { [int]$cim.ParentProcessId } else { $null }

    $execPath = $null
    try {
      if ($proc.Path) { $execPath = [string]$proc.Path }
    } catch {}
    if (-not $execPath -and $null -ne $cim -and $cim.ExecutablePath) {
      $execPath = [string]$cim.ExecutablePath
    }

    $cpuMs = $null
    try {
      $cpuMs = [math]::Round($proc.TotalProcessorTime.TotalMilliseconds, 2)
    } catch {}

    $threads = $null
    try {
      if ($null -ne $proc.Threads) { $threads = [int]$proc.Threads.Count }
    } catch {}

    $startIso = $null
    try {
      $startIso = $proc.StartTime.ToUniversalTime().ToString('o')
    } catch {}
    if (-not $startIso -and $null -ne $cim -and $null -ne $cim.CreationDate) {
      try {
        $startIso = ([datetime]$cim.CreationDate).ToUniversalTime().ToString('o')
      } catch {}
    }

    $title = $null
    try {
      if ($proc.MainWindowTitle -and $proc.MainWindowTitle.Trim().Length -gt 0) {
        $title = $proc.MainWindowTitle.Trim()
      }
    } catch {}

    $ws = $null
    $pm = $null
    $si = $null
    try { $ws = [int64]$proc.WorkingSet64 } catch {}
    try { $pm = [int64]$proc.PrivateMemorySize64 } catch {}
    try { $si = [int]$proc.SessionId } catch {}

    $entry = [ordered]@{
      p = $procId
      n = $procName
    }
    if ($null -ne $ws) { $entry.ws = $ws }
    if ($null -ne $pm) { $entry.pm = $pm }
    if ($null -ne $si) { $entry.si = $si }
    if ($null -ne $parentPid) { $entry.pp = $parentPid }
    if ($execPath) { $entry.ep = $execPath }
    if ($null -ne $cpuMs) { $entry.ct = $cpuMs }
    if ($null -ne $threads) { $entry.tc = $threads }
    if ($startIso) { $entry.st = $startIso }
    if ($title) { $entry.wt = $title }

    $rows.Add($entry)
  } catch {
    continue
  }
}

[ordered]@{
  capturedAt = [DateTime]::UtcNow.ToString('o')
  processes = $rows.ToArray()
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

const STORAGE_VOLUMES_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]

$storageDevices = @()
try {
  $diskRows = @(Get-CimInstance -ClassName Win32_DiskDrive)
  $storageDevices = @($diskRows | ForEach-Object {
    [ordered]@{
      name = $_.Caption
      model = $_.Model
      interfaceType = $_.InterfaceType
      mediaType = $_.MediaType
      sizeBytes = if ($_.Size) { [int64]$_.Size } else { $null }
    }
  })
} catch {
  $warnings.Add("DiskDrive query failed: $($_.Exception.Message)")
}

$storageVolumes = @()
try {
  $volRows = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DriveType=2 OR DriveType=3")
  $storageVolumes = @($volRows | ForEach-Object {
    [ordered]@{
      mount = $_.DeviceID
      label = $_.VolumeName
      fileSystem = $_.FileSystem
      driveType = if ($_.DriveType -eq 2) { 'removable' } elseif ($_.DriveType -eq 3) { 'fixed' } else { 'unknown' }
      totalBytes = if ($_.Size) { [int64]$_.Size } else { $null }
      freeBytes = if ($null -ne $_.FreeSpace) { [int64]$_.FreeSpace } else { $null }
    }
  })
} catch {
  $warnings.Add("LogicalDisk query failed: $($_.Exception.Message)")
}

[ordered]@{
  devices = $storageDevices
  volumes = $storageVolumes
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

const NETWORK_ADAPTERS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]
$adapters = New-Object System.Collections.Generic.List[object]
$stats = New-Object System.Collections.Generic.List[object]
$statsSource = 'none'

$cimByIndex = @{}
try {
  $cimAdapters = @(Get-CimInstance -ClassName Win32_NetworkAdapter -Property InterfaceIndex,NetConnectionID,Name,PhysicalAdapter,AdapterType,NetConnectionStatus,Speed,MACAddress -OperationTimeoutSec 2 -ErrorAction Stop)
  foreach ($ca in $cimAdapters) {
    if ($null -ne $ca.InterfaceIndex) {
      $cimByIndex[[int]$ca.InterfaceIndex] = $ca
    }
  }
} catch {
  $warnings.Add("CIM physical adapter enrichment unavailable: $($_.Exception.Message)")
}

function Strip-Ipv6Scope([string]$value) {
  if ([string]::IsNullOrWhiteSpace($value)) { return $null }
  $parts = $value -split '%'
  $clean = $parts[0].Trim()
  if ($clean.Length -eq 0) { return $null }
  return $clean
}

try {
  $nics = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
  $hasAnyStats = $false

  foreach ($nic in $nics) {
    if ($null -eq $nic) { continue }

    $idx = $null
    $ipv4List = New-Object System.Collections.Generic.List[object]
    $ipv6List = New-Object System.Collections.Generic.List[object]
    $gateways = New-Object System.Collections.Generic.List[string]
    $dnsServers = New-Object System.Collections.Generic.List[string]
    $seenGw = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    $seenDns = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)

    try {
      $props = $nic.GetIPProperties()
      if ($null -ne $props) {
        try {
          $v4Props = $props.GetIPv4Properties()
          if ($null -ne $v4Props -and $v4Props.Index -ge 0) { $idx = [int]$v4Props.Index }
        } catch { }
        if ($null -eq $idx) {
          try {
            $v6Props = $props.GetIPv6Properties()
            if ($null -ne $v6Props -and $v6Props.Index -ge 0) { $idx = [int]$v6Props.Index }
          } catch { }
        }

        if ($null -ne $props.UnicastAddresses) {
          foreach ($ua in $props.UnicastAddresses) {
            if ($null -eq $ua -or $null -eq $ua.Address) { continue }
            $family = $ua.Address.AddressFamily
            $addrStr = Strip-Ipv6Scope $ua.Address.IPAddressToString
            if ($null -eq $addrStr) { continue }

            $prefixLen = $null
            try {
              if ($null -ne $ua.PrefixLength -and [int]$ua.PrefixLength -ge 0) {
                $prefixLen = [int]$ua.PrefixLength
              }
            } catch {
              $prefixLen = $null
            }

            if ($family -eq [System.Net.Sockets.AddressFamily]::InterNetwork) {
              $ipv4List.Add([ordered]@{
                address = $addrStr
                prefixLength = $prefixLen
              })
            } elseif ($family -eq [System.Net.Sockets.AddressFamily]::InterNetworkV6) {
              $ipv6List.Add([ordered]@{
                address = $addrStr
                prefixLength = $prefixLen
              })
            }
          }
        }

        if ($null -ne $props.GatewayAddresses) {
          foreach ($gw in $props.GatewayAddresses) {
            if ($null -eq $gw -or $null -eq $gw.Address) { continue }
            $gwStr = Strip-Ipv6Scope $gw.Address.IPAddressToString
            if ($null -eq $gwStr -or $gwStr -eq '0.0.0.0' -or $gwStr -eq '::') { continue }
            if ($seenGw.Add($gwStr)) {
              $gateways.Add($gwStr)
            }
          }
        }

        if ($null -ne $props.DnsAddresses) {
          foreach ($dns in $props.DnsAddresses) {
            if ($null -eq $dns) { continue }
            $dnsStr = Strip-Ipv6Scope $dns.IPAddressToString
            if ($null -eq $dnsStr -or $dnsStr -eq '0.0.0.0' -or $dnsStr -eq '::') { continue }
            if ($seenDns.Add($dnsStr)) {
              $dnsServers.Add($dnsStr)
            }
          }
        }
      }
    } catch {
      $warnings.Add("IP properties unavailable for $($nic.Name): $($_.Exception.Message)")
    }

    $mac = $null
    try {
      $phys = $nic.GetPhysicalAddress()
      if ($null -ne $phys) {
        $rawMac = [string]$phys.ToString()
        if ($rawMac -and $rawMac.Length -eq 12 -and $rawMac -ne '000000000000') {
          $mac = $rawMac
        }
      }
    } catch { }

    $cimEntry = if ($null -ne $idx -and $cimByIndex.ContainsKey($idx)) { $cimByIndex[$idx] } else { $null }
    if ($null -eq $mac -and $null -ne $cimEntry -and $cimEntry.MACAddress) {
      $mac = [string]$cimEntry.MACAddress
    }

    $linkSpeed = $null
    try {
      if ($nic.Speed -gt 0 -and $nic.Speed -lt [long]::MaxValue) {
        $linkSpeed = [double]$nic.Speed
      }
    } catch { }
    if ($null -eq $linkSpeed -and $null -ne $cimEntry -and $null -ne $cimEntry.Speed) {
      try {
        $cimSpeed = [double]$cimEntry.Speed
        if ($cimSpeed -gt 0 -and $cimSpeed -lt [double]1e15) {
          $linkSpeed = $cimSpeed
        }
      } catch { }
    }

    $isVirtual = $null
    if ($null -ne $cimEntry -and $null -ne $cimEntry.PhysicalAdapter) {
      $isVirtual = -not ([bool]$cimEntry.PhysicalAdapter)
    }

    $nicType = $null
    try { $nicType = [string]$nic.NetworkInterfaceType } catch { }
    $isLoopback = ($nicType -eq 'Loopback')

    $statusStr = $null
    try { $statusStr = [string]$nic.OperationalStatus } catch { }

    $adapterTypeLabel = if ($null -ne $cimEntry -and $cimEntry.AdapterType) { [string]$cimEntry.AdapterType } else { $null }

    $adapters.Add([ordered]@{
      name = [string]$nic.Name
      description = if ($nic.Description) { [string]$nic.Description } else { $null }
      interfaceIndex = $idx
      status = $statusStr
      macAddress = $mac
      linkSpeed = $linkSpeed
      mediaType = $nicType
      physicalMediaType = $adapterTypeLabel
      isVirtual = $isVirtual
      isLoopback = $isLoopback
      ipv4 = $ipv4List.ToArray()
      ipv6 = $ipv6List.ToArray()
      gateways = $gateways.ToArray()
      dnsServers = $dnsServers.ToArray()
    })

    $ipStats = $null
    try {
      $ipStats = $nic.GetIPStatistics()
    } catch {
      try {
        $ipStats = $nic.GetIPv4Statistics()
      } catch {
        $ipStats = $null
      }
    }
    if ($null -ne $ipStats) {
      $rx = $null
      $tx = $null
      try { $rx = [double]$ipStats.BytesReceived } catch { }
      try { $tx = [double]$ipStats.BytesSent } catch { }
      if ($null -ne $rx -and $null -ne $tx -and $rx -ge 0 -and $tx -ge 0) {
        $hasAnyStats = $true
        $stats.Add([ordered]@{
          name = [string]$nic.Name
          interfaceIndex = $idx
          receivedBytes = $rx
          sentBytes = $tx
        })
      }
    }
  }

  if ($hasAnyStats) {
    $statsSource = 'dotnet'
  }
} catch {
  $warnings.Add(".NET NetworkInterface enumeration failed: $($_.Exception.Message)")
}

if ($adapters.Count -eq 0 -and $cimByIndex.Count -gt 0) {
  foreach ($ca in $cimByIndex.Values) {
    $statusLabel = switch ([int]$ca.NetConnectionStatus) {
      2 { 'Up' }
      7 { 'Disconnected' }
      0 { 'Disconnected' }
      default { 'Unknown' }
    }
    $adapters.Add([ordered]@{
      name = if ($ca.NetConnectionID) { [string]$ca.NetConnectionID } elseif ($ca.Name) { [string]$ca.Name } else { "Adapter $($ca.InterfaceIndex)" }
      description = if ($ca.Name) { [string]$ca.Name } else { $null }
      interfaceIndex = if ($null -ne $ca.InterfaceIndex) { [int]$ca.InterfaceIndex } else { $null }
      status = $statusLabel
      macAddress = if ($ca.MACAddress) { [string]$ca.MACAddress } else { $null }
      linkSpeed = if ($null -ne $ca.Speed) { try { [double]$ca.Speed } catch { $null } } else { $null }
      mediaType = if ($ca.AdapterType) { [string]$ca.AdapterType } else { $null }
      physicalMediaType = $null
      isVirtual = if ($null -ne $ca.PhysicalAdapter) { -not ([bool]$ca.PhysicalAdapter) } else { $null }
      isLoopback = $false
      ipv4 = @()
      ipv6 = @()
      gateways = @()
      dnsServers = @()
    })
  }
  $warnings.Add('Used Win32_NetworkAdapter fallback without IP address configuration.')
}

[ordered]@{
  capturedAt = [DateTime]::UtcNow.ToString('o')
  source = 'dotnet'
  statsSource = $statsSource
  adapters = $adapters.ToArray()
  stats = $stats.ToArray()
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 5 -Compress
`.trim();

const NETWORK_STATS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]
$stats = New-Object System.Collections.Generic.List[object]
$source = 'none'

try {
  $nics = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
  foreach ($nic in $nics) {
    if ($null -eq $nic) { continue }
    $idx = $null
    try {
      $props = $nic.GetIPProperties()
      if ($null -ne $props) {
        try {
          $v4Props = $props.GetIPv4Properties()
          if ($null -ne $v4Props -and $v4Props.Index -ge 0) { $idx = [int]$v4Props.Index }
        } catch { }
        if ($null -eq $idx) {
          try {
            $v6Props = $props.GetIPv6Properties()
            if ($null -ne $v6Props -and $v6Props.Index -ge 0) { $idx = [int]$v6Props.Index }
          } catch { }
        }
      }
    } catch { }

    $ipStats = $null
    try {
      $ipStats = $nic.GetIPStatistics()
    } catch {
      try {
        $ipStats = $nic.GetIPv4Statistics()
      } catch {
        $ipStats = $null
      }
    }
    if ($null -eq $ipStats) { continue }

    $rx = $null
    $tx = $null
    try { $rx = [double]$ipStats.BytesReceived } catch { }
    try { $tx = [double]$ipStats.BytesSent } catch { }
    if ($null -ne $rx -and $null -ne $tx -and $rx -ge 0 -and $tx -ge 0) {
      $stats.Add([ordered]@{
        name = [string]$nic.Name
        interfaceIndex = $idx
        receivedBytes = $rx
        sentBytes = $tx
      })
    }
  }
  if ($stats.Count -gt 0) {
    $source = 'dotnet'
  }
} catch {
  $warnings.Add(".NET network statistics failed: $($_.Exception.Message)")
}

if ($stats.Count -eq 0) {
  try {
    $rows = @(Get-NetAdapterStatistics -ErrorAction Stop)
    foreach ($row in $rows) {
      $idx = if ($null -ne $row.ifIndex) { [int]$row.ifIndex } elseif ($null -ne $row.InterfaceIndex) { [int]$row.InterfaceIndex } else { $null }
      if ($null -ne $row.ReceivedBytes -and $null -ne $row.SentBytes) {
        $stats.Add([ordered]@{
          name = if ($row.Name) { [string]$row.Name } else { $null }
          interfaceIndex = $idx
          receivedBytes = [double]$row.ReceivedBytes
          sentBytes = [double]$row.SentBytes
        })
      }
    }
    if ($stats.Count -gt 0) {
      $source = 'net-adapter-stats'
    }
  } catch {
    $warnings.Add("Get-NetAdapterStatistics fallback failed: $($_.Exception.Message)")
  }
}

[ordered]@{
  capturedAt = [DateTime]::UtcNow.ToString('o')
  source = $source
  stats = $stats.ToArray()
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

const APPLICATIONS_LIST_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]
$apps = New-Object System.Collections.Generic.List[object]
$seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)

function Add-AppEntry {
  param(
    [string]$Name,
    [string]$Publisher,
    [string]$Version,
    [string]$InstallLocation,
    [string]$Scope,
    [string]$Source,
    [string]$IdentityHint,
    [string]$InstallDate,
    [Nullable[double]]$EstimatedSizeKb,
    [bool]$HasUninstall,
    [bool]$HasModify,
    [string]$PackageFamilyName,
    [string]$PackageFullName
  )
  if (-not $Name -or $Name.Trim().Length -eq 0) { return }
  $cleanName = $Name.Trim()
  $cleanPub = if ($Publisher) { $Publisher.Trim() } else { '' }
  $cleanScope = if ($Scope) { $Scope.Trim().ToLowerInvariant() } else { 'system' }
  $cleanSource = if ($Source) { $Source.Trim().ToLowerInvariant() } else { 'registry' }
  $cleanHint = if ($IdentityHint) { $IdentityHint.Trim() } else { '' }
  $dedupKey = "$cleanSource|$cleanScope|$cleanName|$cleanPub|$cleanHint"
  if ($seen.Contains($dedupKey)) { return }
  $null = $seen.Add($dedupKey)

  [void]$apps.Add([ordered]@{
    name = $cleanName
    publisher = if ($cleanPub.Length -gt 0) { $cleanPub } else { $null }
    version = if ($Version -and $Version.Trim().Length -gt 0) { $Version.Trim() } else { $null }
    installLocation = if ($InstallLocation -and $InstallLocation.Trim().Length -gt 0) { $InstallLocation.Trim() } else { $null }
    scope = $cleanScope
    source = $cleanSource
    registryKey = if ($cleanSource -eq 'msix') { 'AppxPackage' } else { $cleanHint }
    installDate = if ($InstallDate -and $InstallDate.Trim().Length -gt 0) { $InstallDate.Trim() } else { $null }
    estimatedSizeKb = if ($null -ne $EstimatedSizeKb -and $EstimatedSizeKb -ge 0) { [math]::Round($EstimatedSizeKb) } else { $null }
    hasUninstall = [bool]$HasUninstall
    hasModify = [bool]$HasModify
    packageFamilyName = if ($PackageFamilyName -and $PackageFamilyName.Trim().Length -gt 0) { $PackageFamilyName.Trim() } else { $null }
    packageFullName = if ($PackageFullName -and $PackageFullName.Trim().Length -gt 0) { $PackageFullName.Trim() } else { $null }
  })
}

# 1. HKLM 64-bit & 32-bit uninstall registries
$hklmPaths = @(
  @{ path = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'; label = 'HKLM64' },
  @{ path = 'HKLM:\\Software\\Wow6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'; label = 'HKLM32' }
)
foreach ($entry in $hklmPaths) {
  try {
    $rows = Get-ItemProperty -Path $entry.path -ErrorAction Stop
    foreach ($r in $rows) {
      if ($r.DisplayName -and (-not $r.SystemComponent) -and (-not $r.ParentKeyName)) {
        $hint = if ($r.PSChildName) { "$($entry.label)\\$($r.PSChildName)" } else { $entry.label }
        $sizeVal = $null
        try { if ($null -ne $r.EstimatedSize) { $sizeVal = [double]$r.EstimatedSize } } catch { }
        $hasUninst = ($null -ne $r.UninstallString -and [string]$r.UninstallString -ne '') -or ($null -ne $r.QuietUninstallString -and [string]$r.QuietUninstallString -ne '')
        $hasMod = ($null -ne $r.ModifyPath -and [string]$r.ModifyPath -ne '')
        $iDate = if ($r.InstallDate) { [string]$r.InstallDate } else { $null }
        Add-AppEntry -Name $r.DisplayName -Publisher $r.Publisher -Version $r.DisplayVersion -InstallLocation $r.InstallLocation -Scope 'system' -Source 'registry' -IdentityHint $hint -InstallDate $iDate -EstimatedSizeKb $sizeVal -HasUninstall $hasUninst -HasModify $hasMod -PackageFamilyName '' -PackageFullName ''
      }
    }
  } catch {
    $warnings.Add("Registry scan partial failure ($($entry.label)): $($_.Exception.Message)")
  }
}

# 2. HKCU per-user uninstall registry
$hkcuPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
try {
  $rows = Get-ItemProperty -Path $hkcuPath -ErrorAction Stop
  foreach ($r in $rows) {
    if ($r.DisplayName -and (-not $r.SystemComponent)) {
      $hint = if ($r.PSChildName) { "HKCU\\$($r.PSChildName)" } else { 'HKCU' }
      $sizeVal = $null
      try { if ($null -ne $r.EstimatedSize) { $sizeVal = [double]$r.EstimatedSize } } catch { }
      $hasUninst = ($null -ne $r.UninstallString -and [string]$r.UninstallString -ne '') -or ($null -ne $r.QuietUninstallString -and [string]$r.QuietUninstallString -ne '')
      $hasMod = ($null -ne $r.ModifyPath -and [string]$r.ModifyPath -ne '')
      $iDate = if ($r.InstallDate) { [string]$r.InstallDate } else { $null }
      Add-AppEntry -Name $r.DisplayName -Publisher $r.Publisher -Version $r.DisplayVersion -InstallLocation $r.InstallLocation -Scope 'user' -Source 'registry' -IdentityHint $hint -InstallDate $iDate -EstimatedSizeKb $sizeVal -HasUninstall $hasUninst -HasModify $hasMod -PackageFamilyName '' -PackageFullName ''
    }
  }
} catch {
  $warnings.Add("Registry scan partial failure (HKCU): $($_.Exception.Message)")
}

# 3. MSIX / Appx packages: try -AllUsers when permitted, fall back to current user
$packages = $null
$appxScope = 'system'
try {
  $packages = Get-AppxPackage -AllUsers -ErrorAction Stop
} catch {
  $appxScope = 'user'
  $warnings.Add('All-users AppxPackage query unavailable without elevation; showing current-user packages.')
  try {
    $packages = Get-AppxPackage -ErrorAction Stop
  } catch {
    $warnings.Add("Current-user AppxPackage query failed: $($_.Exception.Message)")
  }
}

if ($packages) {
  foreach ($pkg in $packages) {
    if ($pkg.IsFramework -eq $false -and $pkg.NonRemovable -eq $false) {
      $pub = if ($pkg.PublisherId) { $pkg.PublisherId } else { $null }
      $hint = if ($pkg.PackageFamilyName) { [string]$pkg.PackageFamilyName } else { [string]$pkg.Name }
      $fullName = if ($pkg.PackageFullName) { [string]$pkg.PackageFullName } else { '' }
      Add-AppEntry -Name $pkg.Name -Publisher $pub -Version $pkg.Version -InstallLocation $pkg.InstallLocation -Scope $appxScope -Source 'msix' -IdentityHint $hint -InstallDate '' -EstimatedSizeKb $null -HasUninstall $true -HasModify $false -PackageFamilyName $hint -PackageFullName $fullName
    }
  }
}

[ordered]@{
  capturedAt = [DateTime]::UtcNow.ToString('o')
  applications = $apps.ToArray()
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

const STARTUP_LIST_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]
$entries = New-Object System.Collections.Generic.List[object]

function Get-StartupApprovedMap {
  param([string]$RegPath)
  $map = @{}
  try {
    if (Test-Path -LiteralPath $RegPath) {
      $props = Get-ItemProperty -Path $RegPath -ErrorAction Stop
      foreach ($p in $props.PSObject.Properties) {
        if ($p.Name -in @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')) { continue }
        $bytes = $p.Value
        if ($bytes -is [byte[]] -and $bytes.Length -ge 1) {
          # Windows StartupApproved: 0x02 or 0x06 indicates enabled; odd leading byte (0x03/0x07) indicates disabled
          $map[$p.Name.ToLowerInvariant()] = (($bytes[0] % 2) -eq 0)
        }
      }
    }
  } catch { }
  return $map
}

$hkcuApproved = Get-StartupApprovedMap -RegPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'
$hkcuFolderApproved = Get-StartupApprovedMap -RegPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder'
$hklmApproved = Get-StartupApprovedMap -RegPath 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'
$hklm32Approved = Get-StartupApprovedMap -RegPath 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32'
$hklmFolderApproved = Get-StartupApprovedMap -RegPath 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder'

$regSources = @(
  @{ path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; label = 'HKCU\\Run'; scope = 'user'; kind = 'registry-run'; approved = $hkcuApproved },
  @{ path = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; label = 'HKLM\\Run'; scope = 'system'; kind = 'registry-run'; approved = $hklmApproved },
  @{ path = 'HKLM:\\Software\\Wow6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'; label = 'HKLM\\Wow6432Node\\Run'; scope = 'system'; kind = 'registry-run32'; approved = $hklm32Approved }
)

foreach ($src in $regSources) {
  try {
    if (-not (Test-Path -LiteralPath $src.path)) { continue }
    $props = Get-ItemProperty -Path $src.path -ErrorAction Stop
    foreach ($p in $props.PSObject.Properties) {
      if ($p.Name -in @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')) { continue }
      $val = [string]$p.Value
      if ([string]::IsNullOrWhiteSpace($val)) { continue }
      $key = $p.Name.ToLowerInvariant()
      $isEnabled = if ($src.approved.ContainsKey($key)) { [bool]$src.approved[$key] } else { $true }
      [void]$entries.Add([ordered]@{
        name = [string]$p.Name
        command = $val.Trim()
        location = $src.label
        scope = $src.scope
        sourceKind = $src.kind
        enabled = $isEnabled
      })
    }
  } catch {
    $warnings.Add("Startup registry scan partial failure ($($src.label)): $($_.Exception.Message)")
  }
}

$folderSources = @(
  @{ path = [Environment]::GetFolderPath('Startup'); label = 'User Startup Folder'; scope = 'user'; approved = $hkcuFolderApproved },
  @{ path = [Environment]::GetFolderPath('CommonStartup'); label = 'All Users Startup Folder'; scope = 'system'; approved = $hklmFolderApproved }
)

foreach ($fsrc in $folderSources) {
  if ([string]::IsNullOrWhiteSpace($fsrc.path)) { continue }
  try {
    if (-not (Test-Path -LiteralPath $fsrc.path)) { continue }
    $items = Get-ChildItem -LiteralPath $fsrc.path -File -ErrorAction Stop
    foreach ($item in $items) {
      if ($item.Name -ieq 'desktop.ini') { continue }
      $key = $item.Name.ToLowerInvariant()
      $isEnabled = if ($fsrc.approved.ContainsKey($key)) { [bool]$fsrc.approved[$key] } else { $true }
      [void]$entries.Add([ordered]@{
        name = [string]$item.BaseName
        command = [string]$item.FullName
        location = $fsrc.label
        scope = $fsrc.scope
        sourceKind = 'startup-folder'
        enabled = $isEnabled
      })
    }
  } catch {
    $warnings.Add("Startup folder scan partial failure ($($fsrc.label)): $($_.Exception.Message)")
  }
}

[ordered]@{
  capturedAt = [DateTime]::UtcNow.ToString('o')
  entries = $entries.ToArray()
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

const MAINTENANCE_INSPECT_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]

$rbCount = 0
$rbBytes = [int64]0
$rbAvailable = $false
try {
  $shellApp = New-Object -ComObject Shell.Application
  $rbFolder = $shellApp.Namespace(0x0A)
  if ($rbFolder) {
    $rbAvailable = $true
    $items = $rbFolder.Items()
    $rbCount = $items.Count
    foreach ($item in $items) {
      try {
        if ($item.Size -and $item.Size -gt 0) {
          $rbBytes += [int64]$item.Size
        }
      } catch { }
    }
  }
} catch {
  $warnings.Add("Recycle Bin inspection unavailable: $($_.Exception.Message)")
}

[ordered]@{
  capturedAt = [DateTime]::UtcNow.ToString('o')
  recycleBin = [ordered]@{
    available = $rbAvailable
    itemCount = $rbCount
    estimatedBytes = $rbBytes
  }
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

const DISK_HEALTH_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$warnings = New-Object System.Collections.Generic.List[string]
$disks = New-Object System.Collections.Generic.List[object]

try {
  $rows = @(Get-PhysicalDisk -ErrorAction Stop)
  foreach ($d in $rows) {
    $tempC = $null
    $wearPct = $null
    try {
      $rel = Get-StorageReliabilityCounter -PhysicalDisk $d -ErrorAction Stop
      if ($null -ne $rel.Temperature -and $rel.Temperature -gt 0) { $tempC = [int]$rel.Temperature }
      if ($null -ne $rel.Wear -and $rel.Wear -ge 0) { $wearPct = [int]$rel.Wear }
    } catch { }
    [void]$disks.Add([ordered]@{
      deviceId = if ($d.DeviceId) { [string]$d.DeviceId } else { $null }
      friendlyName = if ($d.FriendlyName) { [string]$d.FriendlyName } else { 'Physical Disk' }
      mediaType = if ($d.MediaType) { [string]$d.MediaType } else { $null }
      busType = if ($d.BusType) { [string]$d.BusType } else { $null }
      healthStatus = if ($d.HealthStatus) { [string]$d.HealthStatus } else { $null }
      operationalStatus = if ($d.OperationalStatus) { [string]$d.OperationalStatus } else { $null }
      sizeBytes = if ($d.Size) { [int64]$d.Size } else { $null }
      temperatureC = $tempC
      wearPercent = $wearPct
    })
  }
} catch {
  $warnings.Add("Disk health query unavailable on this system or without elevation: $($_.Exception.Message)")
}

[ordered]@{
  capturedAt = [DateTime]::UtcNow.ToString('o')
  disks = $disks.ToArray()
  warnings = $warnings.ToArray()
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

export const ALLOWLISTED_SCRIPTS: Record<PowerShellQueryId, string> = {
  'hardware-profile': HARDWARE_PROFILE_SCRIPT,
  'process-list': PROCESS_LIST_SCRIPT,
  'storage-volumes': STORAGE_VOLUMES_SCRIPT,
  'network-adapters': NETWORK_ADAPTERS_SCRIPT,
  'network-stats': NETWORK_STATS_SCRIPT,
  'applications-list': APPLICATIONS_LIST_SCRIPT,
  'startup-list': STARTUP_LIST_SCRIPT,
  'maintenance-inspect': MAINTENANCE_INSPECT_SCRIPT,
  'disk-health': DISK_HEALTH_SCRIPT,
};

export function parseSafeJsonPayload<T>(stdout: string): T | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;

  // Handle occasional non-JSON leading/trailing lines safely without eval
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    return null;
  }

  const candidate = trimmed.slice(firstBrace, lastBrace + 1);
  return JSON.parse(candidate) as T;
}

export async function runAllowlistedPowerShellQuery<T = unknown>(
  rawQueryId: PowerShellQueryId,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxBufferBytes = MAX_OUTPUT_BYTES,
  options?: PowerShellQueryOptions
): Promise<PowerShellQueryResult<T>> {
  const queryId = assertPowerShellQuery(rawQueryId);

  if (options?.signal?.aborted) {
    return {
      ok: false,
      data: null,
      code: 'CANCELLED',
      message: `PowerShell query "${queryId}" was cancelled.`,
    };
  }

  if (process.platform !== 'win32' && !options?.powershellPath) {
    return {
      ok: false,
      data: null,
      code: 'WINDOWS_ONLY',
      message: 'PowerShell hardware queries are available only on Windows.',
    };
  }

  const script = ALLOWLISTED_SCRIPTS[queryId];
  const safeTimeout = Math.max(1000, Math.min(20000, Math.floor(timeoutMs)));
  const safeMaxBuffer = Math.max(256 * 1024, Math.min(MAX_CEILING_BYTES, Math.floor(maxBufferBytes)));
  const executablePath = options?.powershellPath ?? resolveWindowsPowerShellPath();

  return new Promise((resolve) => {
    execFile(
      executablePath,
      ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', script],
      {
        windowsHide: true,
        timeout: safeTimeout,
        maxBuffer: safeMaxBuffer,
        encoding: 'utf8',
        signal: options?.signal,
      },
      (error, stdout, stderr) => {
        if (options?.signal?.aborted) {
          resolve({
            ok: false,
            data: null,
            code: 'CANCELLED',
            message: `PowerShell query "${queryId}" was cancelled.`,
          });
          return;
        }

        if (error) {
          const errCode = (error as NodeJS.ErrnoException).code;
          if (errCode === 'ENOENT' || (error as { syscall?: string }).syscall === 'spawn') {
            resolve({
              ok: false,
              data: null,
              code: 'EXEC_FAILED',
              message: 'Windows PowerShell executable could not be located in System32.',
            });
            return;
          }
          const isTimeout =
            Boolean((error as NodeJS.ErrnoException & { killed?: boolean }).killed) ||
            (error as { signal?: string }).signal === 'SIGTERM';
          resolve({
            ok: false,
            data: null,
            code: isTimeout ? 'TIMEOUT' : 'EXEC_FAILED',
            message: isTimeout
              ? `PowerShell query "${queryId}" timed out after ${safeTimeout}ms.`
              : stderr?.trim() || error.message || `PowerShell query "${queryId}" failed.`,
          });
          return;
        }

        if (!stdout || stdout.trim().length === 0) {
          resolve({
            ok: false,
            data: null,
            code: 'EMPTY_OUTPUT',
            message: `PowerShell query "${queryId}" returned empty output.`,
          });
          return;
        }

        try {
          const parsed = parseSafeJsonPayload<T>(stdout);
          if (parsed === null) {
            resolve({
              ok: false,
              data: null,
              code: 'INVALID_JSON',
              message: `PowerShell query "${queryId}" did not emit valid JSON.`,
            });
            return;
          }
          resolve({ ok: true, data: parsed });
        } catch (parseErr) {
          resolve({
            ok: false,
            data: null,
            code: 'INVALID_JSON',
            message:
              parseErr instanceof Error
                ? `Failed to parse PowerShell JSON output: ${parseErr.message}`
                : 'Failed to parse PowerShell JSON output.',
          });
        }
      }
    );
  });
}
