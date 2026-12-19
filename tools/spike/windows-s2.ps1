# 10 §11 spikes S2 / S3 on a GitHub Windows runner (Administrator, Windows Server). Every check prints
# `SPIKE <id> PASS|FAIL|SKIP <detail>` and writes spike-results/<id>.json; a failure never stops the run.
#   pwsh tools/spike/windows-s2.ps1 -Package <pos-hub-0.n.0-win32-x64 folder> -Repo <checkout>
param(
  [Parameter(Mandatory = $true)][string]$Package,
  [Parameter(Mandatory = $true)][string]$Repo,
  [Parameter(Mandatory = $true)][string]$Out
)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$env:SPIKE_OUT = $Out
New-Item -ItemType Directory -Force $Out | Out-Null
$Spike = Join-Path $Repo 'tools\spike'
$Node = (Get-Command node).Source

function Report([string]$Id, [string]$Status, [string]$Detail, $Data = @{}) {
  Write-Host "SPIKE $Id $Status $Detail"
  @{ id = $Id; status = $Status; detail = $Detail; at = (Get-Date).ToString('o'); data = $Data } |
    ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $Out "$Id.json")
}
function Check([string]$Id, [scriptblock]$Body) {
  Write-Host "::group::$Id"
  try { & $Body } catch { Report $Id 'FAIL' "exception: $($_.Exception.Message) at line $($_.InvocationInfo.ScriptLineNumber)" }
  Write-Host '::endgroup::'
}
function Run([string]$File, [string[]]$Arguments) {
  $o = & $File @Arguments 2>&1 | Out-String
  return @{ code = $LASTEXITCODE; out = $o.Trim() }
}
function Wait-Until([scriptblock]$Cond, [int]$TimeoutMs, [int]$EveryMs = 250) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
    $v = & $Cond
    if ($v) { return $v }
    Start-Sleep -Milliseconds $EveryMs
  }
  return $null
}
function Read-Log([string]$Path) {
  if (-not (Test-Path $Path)) { return @() }
  return @(Get-Content $Path | Where-Object { $_.Trim().Length -gt 0 } | ForEach-Object { $_ | ConvertFrom-Json })
}

# ---------------------------------------------------------------------------------------------- environment facts
$os = Get-CimInstance Win32_OperatingSystem
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$envFacts = @{ os = "$($os.Caption) $($os.Version) build $($os.BuildNumber)"; admin = $isAdmin; user = [Security.Principal.WindowsIdentity]::GetCurrent().Name; pwsh = $PSVersionTable.PSVersion.ToString(); node = (& $Node --version); fs_c = (Get-Volume -DriveLetter C).FileSystem; cpus = $env:NUMBER_OF_PROCESSORS }
$envFacts | ConvertTo-Json | Set-Content (Join-Path $Out 'environment.txt')
Write-Host "environment: $($envFacts | ConvertTo-Json -Compress)"

# The app folder as installed: a copy of the package in Program Files (the service account reads it there), plus the
# spike's scripts beside hub.mjs so they load the package's own node_modules.
$Prog = Join-Path $env:ProgramFiles 'PosHubSpike'
$App = Join-Path $Prog 'app'
New-Item -ItemType Directory -Force $Prog | Out-Null
Copy-Item -Recurse -Force $Package $App
Copy-Item (Join-Path $Spike 'natives.mjs') $App
Copy-Item (Join-Path $Spike 'backup-stall.mjs') $App
Copy-Item (Join-Path $Spike 'lib.mjs') (Join-Path $App 'spike-lib.mjs')
$HubExe = Join-Path $App 'pos-hub.exe'
$HubMjs = Join-Path $App 'hub.mjs'

# ------------------------------------------------------------------------------------------------- S2-lock (A6i)
Check 'S2-lock' {
  Push-Location (Join-Path $Repo 'apps\hub')
  try { & pnpm exec tsx (Join-Path $Spike 'lock.mjs') } finally { Pop-Location }
  if (-not (Test-Path (Join-Path $Out 'S2-lock.json'))) { Report 'S2-lock' 'FAIL' "lock.mjs wrote no result (exit $LASTEXITCODE)" }
}

# ------------------------------------------------------------------------------------- S2-fsync + Write-VolumeCache
Check 'S2-fsync' { & $Node (Join-Path $Spike 'fsync.mjs') (Join-Path $env:ProgramData 'PosHubSpikeFs') }
Check 'S2-volcache' {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Write-VolumeCache -DriveLetter C -ErrorAction Stop
  $t = $sw.ElapsedMilliseconds
  # the hub's own constant (FLUSH_VOLUME) through powershell.exe 5.1, the drive in POS_HUB_DRIVE
  $env:POS_HUB_DRIVE = 'C'
  $r = Run 'powershell.exe' @('-NoProfile', '-NonInteractive', '-Command', "`$ErrorActionPreference = 'Stop'; Write-VolumeCache -DriveLetter `$env:POS_HUB_DRIVE")
  Report 'S2-volcache' ($(if ($r.code -eq 0) { 'PASS' } else { 'FAIL' })) "Write-VolumeCache C: as Administrator $t ms (pwsh); FLUSH_VOLUME via powershell.exe exit $($r.code) $($r.out)" @{ ms = $t; ps51 = $r }
}

# ------------------------------------------------------------------------------- S3 natives + hub as the runner user
Check 'S3-natives-user' {
  $r = Run $HubExe @((Join-Path $App 'natives.mjs'))
  $j = $r.out | ConvertFrom-Json
  $ok = ($j.sqlite -like 'ok*') -and ($j.argon2 -like 'ok*')
  Report 'S3-natives-user' ($(if ($ok) { 'PASS' } else { 'FAIL' })) "as $($envFacts.user) with the package's pos-hub.exe ($($j.node)): better-sqlite3 $($j.sqlite); @node-rs/argon2 $($j.argon2)" $j
}
function New-HubConfig([string]$Dir, [int]$Port, [bool]$Provisioned) {
  New-Item -ItemType Directory -Force (Join-Path $Dir 'data'), (Join-Path $Dir 'backups'), (Join-Path $Dir 'run') | Out-Null
  $cfg = [ordered]@{ cloud_base_url = 'https://pos.linecard.co'; http_port = $Port; data_dir = (Join-Path $Dir 'data'); backup_dir = (Join-Path $Dir 'backups'); min_client_version = '1.0.0' }
  if ($Provisioned) {
    $cfg.provisioned = [ordered]@{ tenant_id = '01JSPIKETENANT0000000000000'; branch_id = '01JSPIKEBRANCH0000000000000'; branch_name = 'Spike'; branch_api_key = 'spike-not-a-key' }
    $cfg.backup_encryption_key = [Convert]::ToBase64String((1..32 | ForEach-Object { [byte]$_ }))
  }
  $path = Join-Path $Dir 'config.json'
  $cfg | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8NoBOM $path
  return $path
}
Check 'S3-hub-user' {
  $dir = Join-Path $env:RUNNER_TEMP 'hub-setup'
  $cfg = New-HubConfig $dir 18091 $false
  & $Node (Join-Path $Spike 'hub-run.mjs') 'S3-hub-user' $HubExe $HubMjs $dir $cfg 18091
}
Check 'S3-hub-provisioned-user' {
  $dir = Join-Path $env:RUNNER_TEMP 'hub-prov'
  $cfg = New-HubConfig $dir 18092 $true
  & $Node (Join-Path $Spike 'hub-run.mjs') 'S3-hub-provisioned-user' $HubExe $HubMjs $dir $cfg 18092 'expect-db-missing'
}

# ---------------------------------------------------------------------------------------------- S2-backup-stall
Check 'S2-backup-stall' {
  $env:SPIKE_OUT = $Out
  & $HubExe (Join-Path $App 'backup-stall.mjs') (Join-Path $env:ProgramData 'PosHubSpikeBackup') 1024
  Remove-Item -Recurse -Force (Join-Path $env:ProgramData 'PosHubSpikeBackup') -ErrorAction SilentlyContinue
}

# ------------------------------------------------------------------------------------- S2-ask (Inno Setup, I-3)
Check 'S2-ask' {
  $iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  $installed = 'preinstalled'
  if (-not $iscc) {
    $c = Get-Command iscc -ErrorAction SilentlyContinue
    if ($c) { $iscc = $c.Source }
  }
  if (-not $iscc) {
    $installed = 'choco'
    choco install innosetup -y --no-progress | Out-Null
    $iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  }
  if (-not $iscc) { Report 'S2-ask' 'SKIP' 'Inno Setup not on the runner and choco install failed'; return }
  $ver = (Get-Item $iscc).VersionInfo.FileVersion
  $build = Join-Path $env:RUNNER_TEMP 'inno'
  New-Item -ItemType Directory -Force $build | Out-Null
  $c = Run $iscc @("/O$build", (Join-Path $Spike 'ask.iss'))
  if ($c.code -ne 0) { Report 'S2-ask' 'FAIL' "ISCC $ver exit $($c.code)" @{ iscc = $c.out }; return }
  $ask = Join-Path $env:ProgramData 'PosHubSpikeAsk\ask-1'
  Remove-Item -Recurse -Force $ask -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force $ask | Out-Null
  $log = Join-Path $Out 'inno-setup.log'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath (Join-Path $build 'spike-ask.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', "/LOG=`"$log`"", "/ASKDIR=`"$ask`"", "/NODE=`"$Node`"", "/ASKER=`"$(Join-Path $Spike 'asker.mjs')`"") -PassThru -Wait
  $t = $sw.ElapsedMilliseconds
  $trace = if (Test-Path "$ask\inno-trace.txt") { Get-Content -Raw "$ask\inno-trace.txt" } else { '' }
  $files = @(Get-ChildItem $ask | ForEach-Object Name)
  $result = if (Test-Path "$ask\result.json") { Get-Content -Raw "$ask\result.json" | ConvertFrom-Json } else { $null }
  $ok = ($p.ExitCode -eq 0) -and ($null -ne $result) -and $result.ok -and ($result.answers.Count -eq 2) -and ($result.answers[0].value -eq 'yes') -and ($result.answers[1].value -eq 'OLD HUB IS OFF') -and (Test-Path "$ask\inno-done.txt")
  Report 'S2-ask' ($(if ($ok) { 'PASS' } else { 'FAIL' })) "Inno Setup $ver ($installed), /VERYSILENT setup exit $($p.ExitCode) in $t ms: Exec ewNoWait child, 2 questions answered by file, result.json seen by Setup: $([bool]$ok)" @{ exit = $p.ExitCode; ms = $t; trace = $trace; files = $files; result = $result }
}

# --------------------------------------------------------------------------------------- S2-service (WinSW, I-1)
$Svc = 'PosHub'
$SvcHome = Join-Path $env:ProgramData 'PosHub'
$SpikeDir = Join-Path $SvcHome 'spike'
$WinSW = Join-Path $Prog 'pos-hub-service.exe'
$serviceReady = $false
Check 'S2-service-install' {
  $url = 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe'
  Invoke-WebRequest -Uri $url -OutFile $WinSW
  $hash = (Get-FileHash $WinSW -Algorithm SHA256).Hash.ToLower()
  $pinned = Join-Path $Repo 'apps\hub\deploy\windows\winsw.sha256'
  $pin = if (Test-Path $pinned) { (Get-Content $pinned -Raw).Trim().Split()[0].ToLower() } else { $null }
  if ($pin -and $pin -ne $hash) { Report 'S2-service-install' 'FAIL' "WinSW-x64.exe sha256 $hash != pinned $pin"; return }
  Copy-Item $HubExe (Join-Path $Prog 'pos-hub-launcher.exe')   # the launcher's own Node copy (§3.3)
  Copy-Item (Join-Path $Spike 'stub-service.mjs') $Prog

  # A8 folder: inheritance off, SYSTEM + Administrators; the service SID granted BEFORE the service exists (HA6-13)
  New-Item -ItemType Directory -Force $SvcHome, $SpikeDir, (Join-Path $SvcHome 'logs') | Out-Null
  $acl0 = Run 'icacls.exe' @($SvcHome, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F')
  $sid0 = Run 'sc.exe' @('showsid', $Svc)
  $sid = ([regex]'S-1-5-80-[0-9-]+').Match($sid0.out).Value
  $grantSidBefore = Run 'icacls.exe' @($SvcHome, '/grant', "*${sid}:(OI)(CI)M")
  $nameDir = Join-Path $env:ProgramData 'PosHubSpikeAclName'
  New-Item -ItemType Directory -Force $nameDir | Out-Null
  $grantNameBefore = Run 'icacls.exe' @($nameDir, '/grant', "NT SERVICE\${Svc}:(OI)(CI)M")

  $xml = @"
<service>
  <id>$Svc</id>
  <name>POS Hub (spike)</name>
  <description>10 spike S2</description>
  <executable>$Prog\pos-hub-launcher.exe</executable>
  <arguments>"$Prog\stub-service.mjs"</arguments>
  <env name="POS_HUB_HOME" value="$SvcHome"/>
  <env name="POS_SPIKE_DIR" value="$SpikeDir"/>
  <env name="POS_SPIKE_TMP" value="$SpikeDir"/>
  <onfailure action="restart" delay="2 sec"/>
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>30 sec</stoptimeout>
  <logpath>$SvcHome\logs</logpath>
  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>8</keepFiles></log>
  <startmode>Manual</startmode>
</service>
"@
  Set-Content -Encoding utf8NoBOM (Join-Path $Prog 'pos-hub-service.xml') $xml
  $install = Run $WinSW @('install')
  $config = Run 'sc.exe' @('config', $Svc, 'obj=', "NT SERVICE\$Svc")
  $qc = Run 'sc.exe' @('qc', $Svc)
  $qf = Run 'sc.exe' @('qfailure', $Svc)
  $sid1 = Run 'sc.exe' @('showsid', $Svc)
  $sidtype = Run 'sc.exe' @('qsidtype', $Svc)
  # I-2 step 3 order: service + account first, then the A8 ACL by the service SID
  $grantHomeAfter = Run 'icacls.exe' @($SvcHome, '/grant', "*${sid}:(OI)(CI)M")
  $nameDir2 = Join-Path $env:ProgramData 'PosHubSpikeAclName2'
  New-Item -ItemType Directory -Force $nameDir2 | Out-Null
  $grantNameAfter = Run 'icacls.exe' @($nameDir2, '/grant', "NT SERVICE\${Svc}:(OI)(CI)M")
  $grantSidAfter = Run 'icacls.exe' @($nameDir2, '/grant', "*${sid}:(OI)(CI)M")
  $aclNow = Run 'icacls.exe' @($SvcHome)
  $startName = ([regex]'SERVICE_START_NAME\s*:\s*(.+)').Match($qc.out).Groups[1].Value.Trim()
  $script:serviceReady = ($install.code -eq 0) -and ($config.code -eq 0) -and ($startName -eq "NT SERVICE\$Svc")
  $data = @{ winsw_sha256 = $hash; pinned = $pin; sid = $sid; showsid_before = $sid0.out; showsid_after = $sid1.out; qsidtype = $sidtype.out; acl_reset = $acl0; grant_sid_before = $grantSidBefore; grant_name_before = $grantNameBefore; grant_name_after = $grantNameAfter; grant_sid_after = $grantSidAfter; grant_home_after = $grantHomeAfter; acl = $aclNow.out; install = $install; config = $config; qc = $qc.out; qfailure = $qf.out }
  Report 'S2-service-install' ($(if ($script:serviceReady) { 'PASS' } else { 'FAIL' })) "WinSW 2.12.0 x64 sha256 $hash ($(if ($pin) { 'matches pin' } else { 'no winsw.sha256 in the repo: recorded' })); install exit $($install.code); sc config obj= NT SERVICE\$Svc exit $($config.code), START_NAME $startName" $data
  # run 4: a grant by SID before the service exists fails (1332): only the spec's order (service first) can work
  $aclOk = ($sid -ne '') -and ($grantHomeAfter.code -eq 0) -and ($grantNameAfter.code -eq 0) -and ($grantSidAfter.code -eq 0)
  Report 'S2-service-acl' ($(if ($aclOk) { 'PASS' } else { 'FAIL' })) "after the service exists: icacls by SID on ProgramData\PosHub exit $($grantHomeAfter.code), by name exit $($grantNameAfter.code), by SID exit $($grantSidAfter.code). Before it exists: sc showsid gives $sid, but icacls by that SID exit $($grantSidBefore.code); by name before: exit $($grantNameBefore.code) ($(($grantNameBefore.out -split "`n")[0])); by name after: exit $($grantNameAfter.code); by SID after: exit $($grantSidAfter.code); qsidtype: $((($sidtype.out -split "`n") | Where-Object { $_ -match 'SERVICE_SID_TYPE' }) -join ' ')" $data
}

function Reset-Plan($Plan) {
  Remove-Item -Force (Join-Path $SpikeDir 'log.jsonl'), (Join-Path $SpikeDir 'starts.txt') -ErrorAction SilentlyContinue
  $Plan | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8NoBOM (Join-Path $SpikeDir 'plan.json')
}
function Save-WinSWLogs([string]$Tag) {
  $dest = Join-Path $Out "winsw-logs-$Tag"
  New-Item -ItemType Directory -Force $dest | Out-Null
  Copy-Item (Join-Path $SvcHome 'logs\*') $dest -ErrorAction SilentlyContinue
  Copy-Item (Join-Path $SpikeDir 'log.jsonl') $dest -ErrorAction SilentlyContinue
}

Check 'S2-service-restart' {
  if (-not $script:serviceReady) { Report 'S2-service-restart' 'SKIP' 'service not installed'; return }
  Reset-Plan @{ mode = 'exits'; exits = @(3, 4, 0) }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $start = Run 'sc.exe' @('start', $Svc)
  $first = Wait-Until { @(Read-Log (Join-Path $SpikeDir 'log.jsonl') | Where-Object event -eq 'start').Count -ge 1 } 20000 500
  $sidtypeFix = $null
  if (-not $first) {
    # the account did not start: record why, then try with an unrestricted service SID (sc sidtype)
    $q0 = Run 'sc.exe' @('query', $Svc)
    $sidtypeFix = @{ query_before = $q0.out; sidtype = (Run 'sc.exe' @('sidtype', $Svc, 'unrestricted')); events = (Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Service Control Manager' } -MaxEvents 8 -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id): $($_.Message)" }) }
    Write-Host "service did not start: $($sidtypeFix | ConvertTo-Json -Depth 4)"
    Stop-Service $Svc -Force -ErrorAction SilentlyContinue
    Reset-Plan @{ mode = 'exits'; exits = @(3, 4, 0) }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $start = Run 'sc.exe' @('start', $Svc)
    $first = Wait-Until { @(Read-Log (Join-Path $SpikeDir 'log.jsonl') | Where-Object event -eq 'start').Count -ge 1 } 20000 500
    if (-not $first) {
      # still nothing: the .NET Framework build of WinSW 2.12.0 in place of the self-contained x64 one
      Stop-Service $Svc -Force -ErrorAction SilentlyContinue
      Invoke-WebRequest -Uri 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW.NET461.exe' -OutFile $WinSW
      $sidtypeFix.net461_sha256 = (Get-FileHash $WinSW -Algorithm SHA256).Hash.ToLower()
      Save-WinSWLogs 'x64-failed'
      Reset-Plan @{ mode = 'exits'; exits = @(3, 4, 0) }
      $sw = [Diagnostics.Stopwatch]::StartNew()
      $start = Run 'sc.exe' @('start', $Svc)
    }
  }
  $three = Wait-Until { @(Read-Log (Join-Path $SpikeDir 'log.jsonl') | Where-Object event -eq 'exit').Count -ge 3 } 60000 500
  $t3 = $sw.ElapsedMilliseconds
  Start-Sleep -Seconds 15   # a 4th start would come 2 s after the exit 0
  $log = Read-Log (Join-Path $SpikeDir 'log.jsonl')
  $starts = @($log | Where-Object event -eq 'start')
  $exits = @($log | Where-Object event -eq 'exit' | ForEach-Object code)
  $state = (Get-Service $Svc).Status.ToString()
  $q = Run 'sc.exe' @('query', $Svc)
  $who = ($starts | ForEach-Object whoami | Select-Object -Unique) -join ','
  $gaps = @()
  for ($i = 1; $i -lt $starts.Count; $i++) { $gaps += [int]([datetime]$starts[$i].at - [datetime]$starts[$i - 1].at).TotalMilliseconds }
  $ok = ($starts.Count -eq 3) -and (($exits -join ',') -eq '3,4,0') -and ($state -eq 'Stopped') -and ($who -eq "nt service\$($Svc.ToLower())")
  Save-WinSWLogs 'restart'
  Write-Host '--- WinSW wrapper log (restart phase) ---'
  Get-ChildItem (Join-Path $SvcHome 'logs') -Filter '*.wrapper.log' -ErrorAction SilentlyContinue | ForEach-Object { Get-Content $_.FullName -Tail 40 }
  Write-Host "--- sc query after the exit 0 ---`n$($q.out)"
  Report 'S2-service-restart' ($(if ($ok) { 'PASS' } else { 'FAIL' })) "exits $($exits -join ',') -> $($starts.Count) starts (gaps $($gaps -join ', ') ms), no start after 0 in 15 s, state $state, running as $who$(if ($sidtypeFix) { ' (only after sc sidtype unrestricted)' })" @{ sidtype_fix = $sidtypeFix; sc_start = $start; starts = $starts; exits = $exits; state = $state; sc_query = $q.out; three_after_ms = $t3 }
  if ($state -ne 'Stopped') { Stop-Service $Svc -Force -ErrorAction SilentlyContinue }
}

Check 'S2-service-ctrlc' {
  if (-not $script:serviceReady) { Report 'S2-service-ctrlc' 'SKIP' 'service not installed'; Report 'S2-service-account' 'SKIP' 'service not installed'; return }
  Reset-Plan @{ mode = 'run'; port = 18093 }
  Start-Service $Svc
  $up = Wait-Until { $l = Read-Log (Join-Path $SpikeDir 'log.jsonl'); (@($l | Where-Object event -eq 'bind').Count -ge 1) -and (@($l | Where-Object event -eq 'cloud').Count -ge 1) } 30000 250
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Stop-Service $Svc
  $stopMs = $sw.ElapsedMilliseconds
  $log = Read-Log (Join-Path $SpikeDir 'log.jsonl')
  $seen = @($log | Where-Object event -eq 'stop-seen' | ForEach-Object what)
  $start = $log | Where-Object event -eq 'start' | Select-Object -First 1
  $run = $log | Where-Object event -eq 'running' | Select-Object -First 1
  $bind = ($log | Where-Object event -eq 'bind' | Select-Object -First 1).result
  $cloud = ($log | Where-Object event -eq 'cloud' | Select-Object -First 1).result
  Save-WinSWLogs 'ctrlc'
  Report 'S2-volume-query-service' 'PASS' "as the service account: Get-Volume POSBACKUP -> $($run.get_volume); Get-Volume all -> $($run.get_volume_all); DriveInfo -> $($run.drive_info)" @{ get_volume = $run.get_volume; get_volume_all = $run.get_volume_all; drive_info = $run.drive_info }
  Report 'S2-service-ctrlc' ($(if ($seen -contains 'SIGINT') { 'PASS' } else { 'FAIL' })) "Stop-Service took $stopMs ms; the child saw: $(if ($seen.Count) { $seen -join ', ' } else { 'nothing (killed)' })" @{ seen = $seen; stop_ms = $stopMs; log = $log }
  $accOk = ($start.whoami -eq "nt service\$($Svc.ToLower())") -and ($run.fsync_rename -like 'ok*') -and ($bind -like 'ok*') -and ($cloud -like 'HTTP 2*')
  Report 'S2-service-account' ($(if ($accOk) { 'PASS' } else { 'FAIL' })) "as $($start.whoami): ProgramData write+fsync+rename $($run.fsync_rename); bind $bind; HTTPS out $cloud" @{ start = $start; running = $run; bind = $bind; cloud = $cloud; up = [bool]$up }
}

Check 'S3-natives-service' {
  if (-not $script:serviceReady) { Report 'S3-natives-service' 'SKIP' 'service not installed'; Report 'S2-service-ipcstop' 'SKIP' 'service not installed'; return }
  $hubDir = Join-Path $SvcHome 'hub'
  $cfg = New-HubConfig $hubDir 18094 $false
  Reset-Plan @{ mode = 'launcher'; node = $HubExe; hub = $HubMjs; home = $hubDir; config = $cfg; natives = (Join-Path $App 'natives.mjs') }
  Start-Service $Svc
  $script:health = $null
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $up = Wait-Until {
    try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:18094/health' -TimeoutSec 3; if ($r.StatusCode -eq 200) { $script:health = $r.Content; return $true } } catch {}
    return $false
  } 120000 500
  $upMs = $sw.ElapsedMilliseconds
  # let the host checks (A30) run once: wait until /health carries host_checks rows
  $null = Wait-Until {
    try { $script:health = (Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:18094/health' -TimeoutSec 5).Content } catch { return $false }
    $h = $script:health | ConvertFrom-Json
    return @($h.data.host_checks).Count -ge 5
  } 90000 2000
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Stop-Service $Svc
  $stopMs = $sw.ElapsedMilliseconds
  $log = Read-Log (Join-Path $SpikeDir 'log.jsonl')
  $nat = ($log | Where-Object event -eq 'natives' | Select-Object -First 1).result
  $natJ = $null
  try { $natJ = $nat | ConvertFrom-Json } catch {}
  $hubExit = $log | Where-Object event -eq 'hub-exit' | Select-Object -First 1
  $seen = @($log | Where-Object event -eq 'stop-seen' | ForEach-Object what)
  $who = ($log | Where-Object event -eq 'start' | Select-Object -First 1).whoami
  Save-WinSWLogs 'launcher'
  $natOk = $up -and $natJ -and ($natJ.sqlite -like 'ok*') -and ($natJ.argon2 -like 'ok*')
  Report 'S3-natives-service' ($(if ($natOk) { 'PASS' } else { 'FAIL' })) "as $who`: natives sqlite $($natJ.sqlite) / argon2 $($natJ.argon2); packaged hub /health 200 after $upMs ms: $([bool]$up)" @{ natives = $natJ; health = $script:health; up_ms = $upMs; log = $log }
  Report 'S2-service-ipcstop' ($(if ($hubExit -and $hubExit.code -eq 0) { 'PASS' } else { 'FAIL' })) "Stop-Service $stopMs ms; launcher saw: $($seen -join ', '); hub exit code $($hubExit.code) signal $($hubExit.signal) $($hubExit.after_stop_ms) ms after the launcher's first stop (WinSW sends Ctrl+C to the hub child too, see log order)" @{ stop_ms = $stopMs; seen = $seen; hub_exit = $hubExit }
  # A30: each hostChecks() query as the service account
  if ($script:health) {
    $h = $script:health | ConvertFrom-Json
    $rows = @($h.data.host_checks | Where-Object { $null -ne $_ })
    $failed = @($rows | Where-Object { $_.detail -like 'check failed*' -or $_.detail -like '*not read*' })
    Report 'S2-hostchecks-service' ($(if ($rows.Count -gt 0 -and $failed.Count -eq 0) { 'PASS' } else { 'FAIL' })) "$($rows.Count) rows as the service account: $(($rows | ForEach-Object { "$($_.id)=$($_.level)" }) -join ', ')$(if ($failed.Count) { "; not read: $(($failed | ForEach-Object { "$($_.id): $($_.detail)" }) -join '; ')" })" @{ rows = $rows; health = $h }
  } else {
    Report 'S2-hostchecks-service' 'FAIL' 'no /health body as the service account'
  }
}

Check 'S2-service-uninstall' {
  if (-not $script:serviceReady) { return }
  $u = Run $WinSW @('uninstall')
  Write-Host "winsw uninstall: $($u.code) $($u.out)"
}

# -------------------------------------------------------------------------------------- Defender (A6f 10 s retry)
Check 'S2-defender' {
  $mp = $null
  try { $mp = Get-MpComputerStatus -ErrorAction Stop } catch {}
  if ($null -eq $mp -or -not $mp.RealTimeProtectionEnabled) {
    Report 'S2-defender' 'SKIP' "Defender real-time protection is off on the runner (AMServiceEnabled=$($mp.AMServiceEnabled), RealTimeProtectionEnabled=$($mp.RealTimeProtectionEnabled)): the hold on app\*.partial needs the mini PC" @{ status = $mp }
    return
  }
  # on: copy the package to app\<v>.partial and try an exclusive open of every file at once (what a rename needs)
  $dst = Join-Path $env:ProgramData 'PosHubSpikeDef\app\pos-hub-spike.partial'
  Remove-Item -Recurse -Force (Split-Path $dst) -ErrorAction SilentlyContinue
  Copy-Item -Recurse $Package $dst
  $held = @()
  foreach ($f in Get-ChildItem -Recurse -File $dst) {
    try { $s = [IO.File]::Open($f.FullName, 'Open', 'ReadWrite', 'None'); $s.Close() } catch { $held += $f.Name }
  }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $renamed = $false
  while (-not $renamed -and $sw.ElapsedMilliseconds -lt 10000) {
    try { Rename-Item $dst 'pos-hub-spike' -ErrorAction Stop; $renamed = $true } catch { Start-Sleep -Milliseconds 200 }
  }
  Report 'S2-defender' ($(if ($renamed) { 'PASS' } else { 'FAIL' })) "Defender on; files held right after the copy: $($held.Count); .partial renamed after $($sw.ElapsedMilliseconds) ms: $renamed" @{ held = $held; rename_ms = $sw.ElapsedMilliseconds; status = $mp }
}

Write-Host 'spike checks done'
exit 0
