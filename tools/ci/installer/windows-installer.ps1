# 10 §6.4 I-1 / I-2 / I-3 / uninstall, A6a, A6d, A6f, A6h, A8, A9, A9b, A9c, U10, U11, T24 on a GitHub Windows runner
# (Administrator), with the REAL launcher of two `package-hub.mjs win32 --test` packages (build 1, build 2):
# install build 1 (the service runs `launcher run`), checks; the build 2 installer in upgrade mode runs the real
# `launcher upgrade` (the service stopped first, so it asks its real "not answering" question): once answered by this
# script writing answer-<n>.json (/ASKEXTERNAL=1), once by the installer itself (/ANSWERS); uninstall, checks;
# reinstall over the kept data. v0.22: upgrade-acl (BR-27, the A8 step in upgrade mode) and operator-busy (BR-31).
# v0.23 BR-42: then the RELEASE form on a clean ProgramData: install, the real setup path against a stand-in cloud
# (fake-cloud.mjs) -> a provisioned hub as NT SERVICE\PosHub whose boot backup finds no stick (not_found, no crash),
# a restore with a well-formed wrong key run by the operator against the running service, a USB backup onto a
# POSBACKUP VHD volume if the runner can attach one (else a LIVE line), and a release repair through the I-3 files.
# Every check prints `INSTALLER <id> PASS|FAIL <detail>`; the run fails if any FAILs.
# A LIVE line is a check this runner cannot make (it stays a live check on the pilot mini PC); it does not fail the run.
#   pwsh windows-installer.ps1 -Setup <0.1.0.exe> -Setup2 <0.2.0.exe> -Pkg1 <dir> -Pkg2 <dir> -HoursTest <exe> -Cases <txt> -Pin <sha> -Out <dir> -ReleaseSetup <exe> -ReleasePkg <dir>
param(
  [Parameter(Mandatory = $true)][string]$Setup,
  [Parameter(Mandatory = $true)][string]$Setup2,
  [Parameter(Mandatory = $true)][string]$Pkg1,
  [Parameter(Mandatory = $true)][string]$Pkg2,
  [Parameter(Mandatory = $true)][string]$HoursTest,
  [Parameter(Mandatory = $true)][string]$Cases,
  [Parameter(Mandatory = $true)][string]$Pin,
  [Parameter(Mandatory = $true)][string]$Out,
  # BR-42: the release form (a `package-hub.mjs win32 --build <n>` package, PosHubSetup.iss without /DAllowTest)
  [Parameter(Mandatory = $true)][string]$ReleaseSetup,
  [Parameter(Mandatory = $true)][string]$ReleasePkg
)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
New-Item -ItemType Directory -Force $Out | Out-Null
$Cases = (Resolve-Path $Cases).Path
$Home_ = Join-Path $env:ProgramData 'PosHub'
$Prog = Join-Path $env:ProgramFiles 'PosHub'
$Pkg1Launcher = (Get-FileHash (Join-Path $Pkg1 'launcher\launcher.mjs')).Hash
$Pkg2Launcher = (Get-FileHash (Join-Path $Pkg2 'launcher\launcher.mjs')).Hash
$Version1 = (Get-Content (Join-Path $Pkg1 'manifest.json') -Raw | ConvertFrom-Json).version
$Version2 = (Get-Content (Join-Path $Pkg2 'manifest.json') -Raw | ConvertFrom-Json).version
$results = [System.Collections.Generic.List[object]]::new()

function Report([string]$Id, [bool]$Ok, [string]$Detail, [switch]$Live) {
  $status = if ($Live) { 'LIVE' } elseif ($Ok) { 'PASS' } else { 'FAIL' }
  $line = "INSTALLER $Id $status $($Detail -replace '\s+', ' ')"
  Write-Host $line
  $results.Add([pscustomobject]@{ id = $Id; status = $status; detail = $Detail })
}
function Check([string]$Id, [scriptblock]$Body) {
  Write-Host "::group::$Id"
  try { & $Body } catch { Report $Id $false "exception: $($_.Exception.Message) at line $($_.InvocationInfo.ScriptLineNumber)" }
  Write-Host '::endgroup::'
}
function Run([string]$File, [string[]]$Arguments) {
  $o = & $File @Arguments 2>&1 | Out-String
  return @{ code = $LASTEXITCODE; out = $o.Trim() }
}
function Wait-Until([scriptblock]$Cond, [int]$TimeoutMs, [int]$EveryMs = 500) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
    $v = & $Cond
    if ($v) { return $v }
    Start-Sleep -Milliseconds $EveryMs
  }
  return $null
}
function Run-Setup([string]$Tag, [string[]]$Extra, [string]$Exe = $Setup) {
  $log = Join-Path $Out "setup-$Tag.log"
  $args_ = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$log") + $Extra
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath $Exe -ArgumentList $args_ -Wait -PassThru
  return @{ code = $p.ExitCode; ms = $sw.ElapsedMilliseconds; log = $log }
}
function Json-File([string]$Path) {
  try { return (Get-Content $Path -Raw -ErrorAction Stop | ConvertFrom-Json) } catch { return $null }
}
function Hash-Of([string]$Path) {
  if (Test-Path $Path) { return (Get-FileHash $Path).Hash } else { return '' }
}
function Stop-Hub() {
  Run 'sc.exe' @('stop', 'PosHub') | Out-Null
  return [bool](Wait-Until { (Get-Service PosHub).Status -eq 'Stopped' } 90000 500)
}
# AD-8: one question file read as the contract says; $null when it is not complete yet
function Read-Question([string]$Path) {
  $q = Json-File $Path
  if ($null -eq $q -or $null -eq $q.id) { return $null }
  return $q
}
function Question-Shape($Q, [int]$N) {
  $names = @($Q.PSObject.Properties.Name)
  $bad = @($names | Where-Object { $_ -notin @('n', 'id', 'type', 'text', 'choices', 'default') })
  $ok = ($Q.n -eq $N) -and ([string]$Q.id -match '^[a-z_]+-[0-9a-f]+$') -and ($Q.type -in @('choice', 'text', 'secret', 'file')) -and ([string]$Q.text).Length -gt 0 -and ($bad.Count -eq 0)
  if ($Q.type -eq 'choice') { $ok = $ok -and (@($Q.choices).Count -gt 0) -and (@($Q.choices | Where-Object { ($null -eq $_.value) -or ($null -eq $_.text) }).Count -eq 0) }
  return $ok
}
# runs an upgrade-mode installer without waiting and answers each question-<n>.json of the real launcher by writing
# answer-<n>.json { id, value } (A9a style: temp + rename) from $Answers (question key -> value); unknown key: no answer
function Run-Setup-Answering([string]$Tag, [string]$Exe, [hashtable]$Answers, [int]$TimeoutMs) {
  $log = Join-Path $Out "setup-$Tag.log"
  $before = @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue | ForEach-Object FullName)
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath $Exe -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$log", '/ASKEXTERNAL=1') -PassThru
  $null = $p.Handle  # keeps the handle so ExitCode is readable after the exit (Start-Process -PassThru without -Wait)
  $seen = [System.Collections.Generic.List[object]]::new()
  $dir = $null
  $n = 1
  $results = @()
  $aclText = ''
  $launcherAlive = [System.Collections.Generic.HashSet[string]]::new()
  while (-not $p.HasExited -and $sw.ElapsedMilliseconds -lt $TimeoutMs) {
    if (-not $dir) {
      $dir = @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notin $before } | ForEach-Object FullName) | Select-Object -First 1
    }
    if ($dir) {
      $la = Join-Path $dir 'launcher-alive'
      if (Test-Path $la) { $t = (Get-Content $la -Raw -ErrorAction SilentlyContinue); if ($t) { [void]$launcherAlive.Add($t) } }
      $r = Json-File (Join-Path $dir 'result.json')
      if ($r) { $results = @($r) }
      $q = Read-Question (Join-Path $dir "question-$n.json")
      if ($q) {
        # BR-42 (R2-3c, run 50460307610): Setup makes the folder, then sets its ACL (icacls), then starts the launcher;
        # the ACL is read once a question exists (so after icacls), never when the folder first appears
        if ($n -eq 1) { $aclText = (& icacls.exe $dir | Out-String) }
        $key = ([string]$q.id) -replace '-[0-9a-f]+$', ''
        $value = $Answers[$key]
        $entry = [pscustomobject]@{ n = $n; key = $key; id = $q.id; type = $q.type; text = $q.text; default = $q.default; choices = (@($q.choices | ForEach-Object { $_.value }) -join '/'); shape = (Question-Shape $q $n); answered = $null }
        if ($null -ne $value) {
          $tmp = Join-Path $dir "answer-$n.json.tmp"
          [IO.File]::WriteAllText($tmp, (@{ id = [string]$q.id; value = [string]$value } | ConvertTo-Json -Compress))
          Move-Item -Force $tmp (Join-Path $dir "answer-$n.json")
          $entry.answered = $value
        }
        $seen.Add($entry)
        $n += 1
      }
    }
    Start-Sleep -Milliseconds 200
  }
  if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; $timedOut = $true } else { $timedOut = $false }
  $p.WaitForExit()
  return @{ code = $p.ExitCode; ms = $sw.ElapsedMilliseconds; log = $log; dir = $dir; questions = $seen; result = ($results | Select-Object -First 1); acl = $aclText; launcher_alive = $launcherAlive.Count; timed_out = $timedOut }
}
# Setup's line `... Upgrade (launcher upgrade): <outcome>: <text> / result.json {..}` -> that result.json, or $null
function Result-Of-Line([string]$Line) {
  if ($Line -notmatch ' / result\.json (\{.*\})\s*$') { return $null }
  try { return ($Matches[1] | ConvertFrom-Json) } catch { return $null }
}
function Upgrade-Line() {
  return @(Install-Lines | Where-Object { $_ -match ' (GREEN|RED) Upgrade \(launcher upgrade\)' }) | Select-Object -Last 1
}
function Hub-Processes() {
  return @(Get-CimInstance Win32_Process -Filter "Name='pos-hub-launcher.exe' OR Name='pos-hub.exe'" | ForEach-Object {
      $o = Invoke-CimMethod -InputObject $_ -MethodName GetOwner
      [pscustomobject]@{ name = $_.Name; pid = $_.ProcessId; path = $_.ExecutablePath; owner = "$($o.Domain)\$($o.User)"; cmd = $_.CommandLine }
    })
}
function Health() {
  try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/health' -TimeoutSec 3; return ($r.Content | ConvertFrom-Json) } catch { return $null }
}
function Acl-Rules([string]$Path) {
  return @((Get-Acl $Path).Access | ForEach-Object { [pscustomobject]@{ who = [string]$_.IdentityReference; rights = [string]$_.FileSystemRights; type = [string]$_.AccessControlType; inherited = $_.IsInherited } })
}
function Machine-Path() { return [Environment]::GetEnvironmentVariable('Path', 'Machine') }
function Install-Lines() {
  $f = Join-Path $Home_ 'logs\install.log'
  if (Test-Path $f) { return @(Get-Content $f) } else { return @() }
}

$wtkKey = 'HKLM:\SYSTEM\CurrentControlSet\Control'
$wtkBefore = (Get-ItemProperty $wtkKey -Name WaitToKillServiceTimeout -ErrorAction SilentlyContinue).WaitToKillServiceTimeout
Write-Host "WaitToKillServiceTimeout before: '$wtkBefore'"

# ------------------------------------------------------------------------------------- A9c / T24: the Pascal hours
Check 'hours-pascal' {
  $res = Join-Path $Out 'hours-result.txt'
  $p = Start-Process -FilePath $HoursTest -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', "/CASES=$Cases", "/OUT=$res") -Wait -PassThru
  $lines = @(Get-Content $res)
  $want = @(Get-Content $Cases | Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') }).Count
  $pass = @($lines | Where-Object { $_ -like 'PASS *' }).Count
  $fail = @($lines | Where-Object { $_ -like 'FAIL *' })
  $lines | ForEach-Object { Write-Host $_ }
  Report 'hours-pascal' (($pass -eq $want) -and ($fail.Count -eq 0) -and ($lines -contains 'DONE')) "opening-hours.iss over the shared case table: $pass / $want PASS (exit $($p.ExitCode)); $($fail -join ' ; ')"
}

# ------------------------------------------------------------------------------------------------- first install
$install = $null
Check 'install' {
  $script:install = Run-Setup 'install' @('/OPENS=11:30', '/CLOSES=02:15', '/PRIVATE=1')
  $lines = Install-Lines
  $red = @($lines | Where-Object { $_ -match ' (RED|SKIPPED) ' })
  $amber = @($lines | Where-Object { $_ -match ' AMBER ' })
  $lines | ForEach-Object { Write-Host $_ }
  Report 'install' (($script:install.code -eq 0) -and ($red.Count -eq 0) -and ($lines.Count -gt 10)) "silent install exit $($script:install.code) in $($script:install.ms) ms; install.log $($lines.Count) lines, red/skipped: $($red -join ' ; '); amber (best effort, allowed): $(($amber | ForEach-Object { ($_ -split ' AMBER ')[1] }) -join ' ; ')"
}

Check 'layout' {
  $files = @('pos-hub-service.exe', 'pos-hub-service.xml', 'pos-hub.cmd', 'launcher\pos-hub-launcher.exe', 'launcher\launcher.mjs', 'unins000.exe')
  $missing = @($files | Where-Object { -not (Test-Path (Join-Path $Prog $_)) })
  $hash = (Get-FileHash (Join-Path $Prog 'pos-hub-service.exe') -Algorithm SHA256).Hash.ToLower()
  $prev = Test-Path (Join-Path $Prog 'launcher.prev')
  $incoming = @(Get-ChildItem (Join-Path $Home_ 'incoming') -Directory -ErrorAction SilentlyContinue | ForEach-Object Name)
  $current = (Json-File (Join-Path $Home_ 'app\current.json')).version
  # A6d / §3.3: the launcher = the package's launcher\launcher.mjs + the package's Node (pos-hub.exe) as pos-hub-launcher.exe
  $mjs = (Hash-Of (Join-Path $Prog 'launcher\launcher.mjs')) -eq $Pkg1Launcher
  $node = (Hash-Of (Join-Path $Prog 'launcher\pos-hub-launcher.exe')) -eq (Hash-Of (Join-Path $Pkg1 'pos-hub.exe'))
  $x86 = Test-Path (Join-Path ${env:ProgramFiles(x86)} 'PosHub')
  Report 'layout' (($missing.Count -eq 0) -and ($hash -eq $Pin) -and (-not $prev) -and ($incoming.Count -eq 1) -and ($current -eq $Version1) -and $mjs -and $node -and (-not $x86)) "Program Files\PosHub missing: [$($missing -join ', ')]; WinSW sha256 $hash (pin $Pin); launcher\launcher.mjs = the package's: $mjs; pos-hub-launcher.exe = the package's pos-hub.exe: $node; launcher.prev after a first install: $prev; Program Files (x86)\PosHub: $x86; incoming: [$($incoming -join ', ')]; app\current.json $current"
}

Check 'service' {
  $qc = Run 'sc.exe' @('qc', 'PosHub')
  $qf = Run 'sc.exe' @('qfailure', 'PosHub')
  $svc = Get-CimInstance Win32_Service -Filter "Name='PosHub'"
  $ok = ($svc.StartName -eq 'NT SERVICE\PosHub') -and ($svc.StartMode -eq 'Auto') -and ($svc.State -eq 'Running') -and ($qf.out -match 'RESTART')
  Write-Host $qc.out; Write-Host $qf.out
  Report 'service' $ok "Win32_Service StartName '$($svc.StartName)', StartMode $($svc.StartMode), State $($svc.State); qfailure restart: $($qf.out -match 'RESTART'); PathName $($svc.PathName)"
}

Check 'hub-runs' {
  $h = Wait-Until { $x = Health; if ($x -and $x.data.status -eq 'setup') { $x } else { $null } } 180000 1000
  $procs = Hub-Processes
  $procs | Format-Table name, pid, owner, path | Out-String | Write-Host
  $launcher = @($procs | Where-Object { $_.name -eq 'pos-hub-launcher.exe' -and $_.cmd -match ' run' })
  $child = @($procs | Where-Object { $_.name -eq 'pos-hub.exe' -and $_.path -like "$Home_\app\$Version1\*" })
  $lj = Json-File (Join-Path $Home_ 'run\launcher.json')
  $cj = Json-File (Join-Path $Home_ 'run\child.json')
  $ok = $h -and ($h.data.hub_version -eq $Version1) -and ($launcher.Count -eq 1) -and ($launcher[0].owner -eq 'NT SERVICE\PosHub') -and ($child.Count -ge 1) -and ($child[0].owner -eq 'NT SERVICE\PosHub') -and
    ($lj.version -eq $Version1) -and ($lj.pid -eq $launcher[0].pid) -and ($cj.pid -eq $child[0].pid)
  Report 'hub-runs' ([bool]$ok) "real launcher run: $(($launcher | ForEach-Object { "$($_.owner) pid $($_.pid) $($_.path)" }) -join '; '); hub child: $(($child | ForEach-Object { "$($_.owner) pid $($_.pid) $($_.path)" }) -join '; '); run\launcher.json $($lj | ConvertTo-Json -Compress); run\child.json $($cj | ConvertTo-Json -Compress); /health: $(if ($h) { ($h.data | ConvertTo-Json -Compress -Depth 4) } else { 'no setup answer in 180 s' })"
}

Check 'firewall' {
  $rules = @(Get-NetFirewallRule -DisplayName 'POS Hub' -ErrorAction SilentlyContinue)
  $r = $rules | Select-Object -First 1
  $port = if ($r) { $r | Get-NetFirewallPortFilter } else { $null }
  $addr = if ($r) { $r | Get-NetFirewallAddressFilter } else { $null }
  $profile = if ($r) { [string]$r.Profile } else { '' }
  $ok = ($rules.Count -eq 1) -and ([string]$r.Enabled -eq 'True') -and ([string]$r.Direction -eq 'Inbound') -and ([string]$r.Action -eq 'Allow') -and
    ($profile -match 'Private') -and ($profile -match 'Public') -and ($profile -notmatch 'Domain') -and ($port.Protocol -eq 'TCP') -and
    (@($port.LocalPort) -join ',' -eq '3000') -and (@($addr.RemoteAddress) -join ',' -eq 'LocalSubnet')
  Report 'firewall' $ok "rules named 'POS Hub': $($rules.Count); enabled $($r.Enabled), $($r.Direction) $($r.Action), profiles '$profile', $($port.Protocol) port $(@($port.LocalPort) -join ','), remote $(@($addr.RemoteAddress) -join ',')"
}

Check 'acl' {
  $acl = Get-Acl $Home_
  $rules = Acl-Rules $Home_
  $rules | Format-Table | Out-String | Write-Host
  $byWho = @{}
  foreach ($x in $rules) { $byWho[$x.who] = $x.rights }
  $others = @($rules | Where-Object { $_.who -notin @('NT AUTHORITY\SYSTEM', 'BUILTIN\Administrators', 'NT SERVICE\PosHub') })
  $ok = $acl.AreAccessRulesProtected -and ($byWho['NT AUTHORITY\SYSTEM'] -match 'FullControl') -and ($byWho['BUILTIN\Administrators'] -match 'FullControl') -and
    ($byWho['NT SERVICE\PosHub'] -match 'Modify') -and ($byWho['NT SERVICE\PosHub'] -notmatch 'FullControl') -and ($others.Count -eq 0)
  $pf = Acl-Rules $Prog
  $pfWrite = @($pf | Where-Object { ($_.who -match 'PosHub|Users|Everyone|Authenticated') -and ($_.rights -match 'Write|Modify|FullControl') -and ($_.type -eq 'Allow') })
  $ok = $ok -and ($pfWrite.Count -eq 0)
  # the service account can write ProgramData (the hub wrote its files there)
  $serviceWrote = @(Get-ChildItem (Join-Path $Home_ 'run') -ErrorAction SilentlyContinue | ForEach-Object Name)
  Report 'acl' $ok "ProgramData\PosHub inheritance off: $($acl.AreAccessRulesProtected); rules: $(($rules | ForEach-Object { "$($_.who)=$($_.rights)" }) -join '; '); others: $($others.Count); Program Files\PosHub writable by the account / Users: $($pfWrite.Count) ($(($pf | ForEach-Object { "$($_.who)=$($_.rights)" }) -join '; ')); run\ written by the service: [$($serviceWrote -join ', ')]"
}

Check 'shutdown-time' {
  $now = (Get-ItemProperty $wtkKey -Name WaitToKillServiceTimeout -ErrorAction SilentlyContinue).WaitToKillServiceTimeout
  $saved = (Get-ItemProperty 'HKLM:\SOFTWARE\PosHub' -Name WaitToKillServiceTimeoutOriginal -ErrorAction SilentlyContinue).WaitToKillServiceTimeoutOriginal
  $want = if ($null -eq $wtkBefore) { '-' } else { [string]$wtkBefore }
  Report 'shutdown-time' (($now -eq '30000') -and ($saved -eq $want)) "WaitToKillServiceTimeout '$now' (before '$wtkBefore'), original saved as '$saved'"
}

Check 'seed-and-hours' {
  $cfg = Json-File (Join-Path $Home_ 'config.json')
  $wu = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -ErrorAction SilentlyContinue
  $seedLine = @(Install-Lines | Where-Object { $_ -match 'Seed config and hub build' }) | Select-Object -Last 1
  $names = @($cfg.PSObject.Properties.Name)
  $ok = ($cfg.opening_hours.opens -eq 11) -and ($cfg.opening_hours.closes -eq 3) -and ($cfg.maintenance_hour -eq 4) -and
    ($names -notcontains 'advertised_host') -and ($names -notcontains 'provisioned') -and ($names -notcontains 'guest_network_cidrs') -and ($cfg.http_port -eq 3000) -and
    ($cfg.data_dir -eq (Join-Path $Home_ 'data')) -and ($cfg.backup_dir -eq (Join-Path $Home_ 'backups')) -and ($cfg.min_client_version -eq '1.0.0') -and
    (Test-Path (Join-Path $Home_ 'data')) -and (Test-Path (Join-Path $Home_ 'backups')) -and ($seedLine -match ' GREEN .*launcher install exit 0') -and
    ($wu.SetActiveHours -eq 1) -and ($wu.ActiveHoursStart -eq 11) -and ($wu.ActiveHoursEnd -eq 3)
  # A6f / A10: the same test package without --allow-test is refused (exit 2) by the real launcher; nothing changes
  $env:POS_HUB_HOME = $Home_; $env:POS_HUB_CONFIG = (Join-Path $Home_ 'config.json')
  $r = Run (Join-Path $Prog 'launcher\pos-hub-launcher.exe') @((Join-Path $Prog 'launcher\launcher.mjs'), 'install', (Join-Path $Home_ "incoming\$Version1"))
  $refused = ($r.code -eq 2) -and ($r.out -match 'test package')
  Report 'seed-and-hours' ($ok -and $refused) "page 11:30-02:15 -> $seedLine; config.json $($cfg | ConvertTo-Json -Compress -Depth 4); active hours policy $($wu.SetActiveHours) $($wu.ActiveHoursStart)-$($wu.ActiveHoursEnd); launcher install without --allow-test -> exit $($r.code): $(($r.out -split "`n" | Where-Object { $_ -notmatch '^\{' }) -join ' / ')"
}

Check 'pos-hub-cmd' {
  # A6h: pos-hub.cmd -> the real `launcher cli` -> app\<current>\pos-hub.exe hub.mjs db-version (read-only, AD-8 last JSON line)
  $r = Run 'cmd.exe' @('/c', "`"$Prog\pos-hub.cmd`" db-version")
  $last = @($r.out -split "`r?`n" | Where-Object { $_.Trim().StartsWith('{') }) | Select-Object -Last 1
  $j = $null
  try { $j = $last | ConvertFrom-Json } catch {}
  $onPath = (Machine-Path) -split ';' -contains $Prog
  $ok = ($r.code -eq 0) -and $j -and ($null -ne $j.missing) -and $onPath
  Report 'pos-hub-cmd' $ok "pos-hub.cmd db-version -> exit $($r.code), last JSON line $last; on the machine PATH: $onPath"
}

# --------------------------------------------------------------- repair / upgrade: the real `launcher upgrade` (I-3)
# The service is stopped first, so step 1 asks its real question `not_answering` ("The hub is not answering. Install
# anyway?", choices yes / no, default yes); this script answers `yes` by writing answer-<n>.json.
Check 'upgrade' {
  $stopped = Stop-Hub
  # BR-27 (R1-9): ProgramData\PosHub as a folder copied in by RB-7 §2 looks: inheritance from ProgramData on again
  # (Users, CREATOR OWNER); the upgrade-mode installer runs the A8 step and takes it back
  $drift = Run 'icacls.exe' @($Home_, '/inheritance:e')
  $driftRules = Acl-Rules $Home_
  $u = Run-Setup-Answering 'upgrade' $Setup2 @{ not_answering = 'yes' } 600000
  $acl = Get-Acl $Home_
  $after = Acl-Rules $Home_
  $others = @($after | Where-Object { $_.who -notin @('NT AUTHORITY\SYSTEM', 'BUILTIN\Administrators', 'NT SERVICE\PosHub') })
  $childOthers = @(Acl-Rules (Join-Path $Home_ 'config.json') | Where-Object { $_.who -notin @('NT AUTHORITY\SYSTEM', 'BUILTIN\Administrators', 'NT SERVICE\PosHub') })
  $aclStep = @(Install-Lines | Where-Object { $_ -match ' (GREEN|RED) Folder permissions \(A8\)' }) | Select-Object -Last 1
  $driftOk = ($drift.code -eq 0) -and (@($driftRules | Where-Object { $_.inherited }).Count -gt 0)
  Report 'upgrade-acl' ($driftOk -and $acl.AreAccessRulesProtected -and ($others.Count -eq 0) -and ($childOthers.Count -eq 0) -and ($aclStep -match ' GREEN ')) "inheritance switched on before the upgrade: $driftOk ($(($driftRules | ForEach-Object { "$($_.who)=$($_.rights)$(if ($_.inherited) { ' (inherited)' })" }) -join '; ')); after: protected $($acl.AreAccessRulesProtected), others on the folder $($others.Count), on config.json $($childOthers.Count) ($(($childOthers | ForEach-Object { "$($_.who)=$($_.rights)" }) -join '; ')); install.log: $aclStep"
  $u.questions | Format-Table n, key, type, default, choices, shape, answered | Out-String | Write-Host
  $q1 = @($u.questions | Where-Object { $_.key -eq 'not_answering' }) | Select-Object -First 1
  $line = Upgrade-Line
  $aclOk = ($u.acl -match 'BUILTIN\\Administrators:\(OI\)\(CI\)\(F\)') -and ($u.acl -notmatch 'NT SERVICE') -and ($u.acl -notmatch 'Users') -and ($u.acl -notmatch 'SYSTEM')
  $askLeft = @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue)
  $current = (Json-File (Join-Path $Home_ 'app\current.json')).version
  $h = Wait-Until { $x = Health; if ($x -and $x.data.hub_version -eq $Version2) { $x } else { $null } } 60000 1000
  $up = Test-Path (Join-Path $Home_ 'run\upgrade.json')
  $op = Test-Path (Join-Path $Home_ 'run\operator.json')
  $committed = Test-Path (Join-Path $Home_ "app\$Version2\COMMITTED")
  # A6d / HA16-11: the package's launcher installed by `launcher upgrade` step 3, the previous one kept as launcher.prev
  $mjs = (Hash-Of (Join-Path $Prog 'launcher\launcher.mjs')) -eq $Pkg2Launcher
  $prevMjs = (Hash-Of (Join-Path $Prog 'launcher.prev\launcher.mjs')) -eq $Pkg1Launcher
  $prevNode = Test-Path (Join-Path $Prog 'launcher.prev\pos-hub-launcher.exe')
  $svc = Get-CimInstance Win32_Service -Filter "Name='PosHub'"
  $lj = Json-File (Join-Path $Home_ 'run\launcher.json')
  # BR-42 (R2-3c): result.json as Setup read it, from its install.log line (Setup deletes the ask folder at once)
  $r = Result-Of-Line $line
  $folderLine = @(Install-Lines | Where-Object { $_ -match ' (GREEN|RED) Question folder' }) | Select-Object -Last 1
  $ok = ($folderLine -match ' GREEN .*\(Administrators only\)') -and $r -and ($r.ok -eq $true) -and ($r.outcome -eq 'installed') -and $stopped -and ($u.code -eq 0) -and (-not $u.timed_out) -and $q1 -and $q1.shape -and ($q1.type -eq 'choice') -and ($q1.default -eq 'yes') -and ($q1.choices -eq 'yes/no') -and ($q1.answered -eq 'yes') -and
    ($u.questions.Count -eq 1) -and ($line -match ' GREEN ') -and ($line -match '"outcome":"installed"') -and ($line -match '"ok":true') -and $aclOk -and ($askLeft.Count -eq 0) -and
    ($current -eq $Version2) -and $h -and ($h.data.status -eq 'setup') -and (-not $up) -and (-not $op) -and $committed -and $mjs -and $prevMjs -and $prevNode -and
    ($svc.State -eq 'Running') -and ($svc.StartName -eq 'NT SERVICE\PosHub') -and ($lj.version -eq $Version2) -and ($u.launcher_alive -ge 1)
  Report 'upgrade' $ok "service stopped first: $stopped; $Setup2 exit $($u.code) in $($u.ms) ms (timed out: $($u.timed_out)); questions: $(($u.questions | ForEach-Object { "#$($_.n) $($_.key) $($_.type) [$($_.choices)] default $($_.default) shape-ok $($_.shape) answered '$($_.answered)'" }) -join ' ; '); launcher-alive values seen: $($u.launcher_alive); result.json (from install.log): $($r | ConvertTo-Json -Compress); seen in the folder by the test too: $([bool]$u.result); install.log: $line; $folderLine; ask folder ACL at question 1 Administrators only: $aclOk; ask folders left: $($askLeft.Count); app\current.json $current, COMMITTED $committed; /health $(if ($h) { $h.data | ConvertTo-Json -Compress } else { 'no 0.2.0' }); upgrade.json left: $up; operator.json left: $op; launcher = build 2's: $mjs; launcher.prev = build 1's: $prevMjs (node $prevNode); run\launcher.json $($lj | ConvertTo-Json -Compress); service $($svc.State) as $($svc.StartName)"
}

# The same installer again, answered by the installer itself (/ANSWERS, its own answer-<n>.json writer): the same
# launcher again leaves launcher.prev as it is (A6d, HA17-10) and `launcher install` repairs / keeps build 2.
Check 'upgrade-again' {
  $stopped = Stop-Hub
  $answers = Join-Path $env:RUNNER_TEMP 'answers.txt'
  Set-Content -Encoding ascii $answers @('yes')
  $u = Run-Setup 'upgrade-again' @("/ANSWERS=$answers") $Setup2
  Remove-Item $answers
  $line = Upgrade-Line
  $current = (Json-File (Join-Path $Home_ 'app\current.json')).version
  $h = Wait-Until { $x = Health; if ($x -and $x.data.hub_version -eq $Version2) { $x } else { $null } } 60000 1000
  $mjs = (Hash-Of (Join-Path $Prog 'launcher\launcher.mjs')) -eq $Pkg2Launcher
  $prevMjs = (Hash-Of (Join-Path $Prog 'launcher.prev\launcher.mjs')) -eq $Pkg1Launcher
  $setupLog = if (Test-Path $u.log) { Get-Content $u.log -Raw } else { '' }
  $asked = $setupLog -match 'question 1 \(choice, id not_answering-'
  $ok = $stopped -and ($u.code -eq 0) -and $asked -and ($line -match ' GREEN ') -and ($line -match '"outcome":"installed"') -and ($current -eq $Version2) -and $h -and $mjs -and $prevMjs
  Report 'upgrade-again' $ok "service stopped first: $stopped; $Setup2 again exit $($u.code) in $($u.ms) ms; the installer answered question 1 (not_answering) from /ANSWERS: $asked; install.log: $line; app\current.json $current; /health 0.2.0: $([bool]$h); launcher = build 2's: $mjs; launcher.prev still build 1's: $prevMjs"
}

# BR-31 (R1-18): a second installer while the first one's launcher holds the operator lock (A6i) -> its launcher exits
# with OPERATOR_BUSY and no result.json; Setup notices the exit and shows that line (not "stopped answering").
# The holder is build 2's installer waiting for its first question (/ASKEXTERNAL=1, not answered yet); the second is
# build 1's installer (another incoming\<version> folder, so Setup's own file copy does not touch the running one).
Check 'operator-busy' {
  $stopped = Stop-Hub
  $before = @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue | ForEach-Object FullName)
  $holder = Start-Process -FilePath $Setup2 -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$(Join-Path $Out 'setup-busy-holder.log')", '/ASKEXTERNAL=1') -PassThru
  $null = $holder.Handle
  $dir = Wait-Until { @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue | Where-Object { ($_.FullName -notin $before) -and (Test-Path (Join-Path $_.FullName 'question-1.json')) } | ForEach-Object FullName) | Select-Object -First 1 } 180000 500
  $held = Test-Path (Join-Path $Home_ 'run\operator.json')
  $b = Run-Setup 'busy' @() $Setup
  $line = Upgrade-Line
  $setupLog = if (Test-Path $b.log) { Get-Content $b.log -Raw } else { '' }
  $timedOut = $setupLog -match 'stopped answering'
  if ($dir) {
    $q = Read-Question (Join-Path $dir 'question-1.json')
    $tmp = Join-Path $dir 'answer-1.json.tmp'
    [IO.File]::WriteAllText($tmp, (@{ id = [string]$q.id; value = 'yes' } | ConvertTo-Json -Compress))
    Move-Item -Force $tmp (Join-Path $dir 'answer-1.json')
  }
  $done = $holder.WaitForExit(600000)
  if (-not $done) { Stop-Process -Id $holder.Id -Force -ErrorAction SilentlyContinue }
  $holderLine = Upgrade-Line
  $h = Wait-Until { $x = Health; if ($x -and $x.data.hub_version -eq $Version2) { $x } else { $null } } 60000 1000
  $ok = $stopped -and [bool]$dir -and $held -and ($line -match ' RED Upgrade') -and ($line -match 'OPERATOR_BUSY') -and (-not $timedOut) -and $done -and ($holderLine -match ' GREEN ') -and [bool]$h
  Report 'operator-busy' $ok "holder asked question 1: $([bool]$dir), operator.json present: $held; second installer exit $($b.code) in $($b.ms) ms, its line: $line; 'stopped answering' in its log: $timedOut; holder finished: $done, its line: $holderLine; /health 0.2.0: $([bool]$h)"
}

# ---------------------------------------------------------------------------------------------------- uninstall
Check 'uninstall' {
  $unins = Join-Path $Prog 'unins000.exe'
  Start-Process -FilePath $unins -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$(Join-Path $Out 'uninstall.log')") -Wait
  # the uninstaller re-runs itself from a temp copy: wait until Program Files\PosHub is gone
  $gone = Wait-Until { -not (Test-Path $Prog) } 180000 1000
  $sc = Run 'sc.exe' @('query', 'PosHub')
  $rules = @(Get-NetFirewallRule -DisplayName 'POS Hub*' -ErrorAction SilentlyContinue)
  $now = (Get-ItemProperty $wtkKey -Name WaitToKillServiceTimeout -ErrorAction SilentlyContinue).WaitToKillServiceTimeout
  $ours = Test-Path 'HKLM:\SOFTWARE\PosHub'
  $kept = @('config.json', 'app\current.json', 'data', 'backups', 'logs\install.log', 'incoming') | ForEach-Object { [pscustomobject]@{ p = $_; there = (Test-Path (Join-Path $Home_ $_)) } }
  $lost = @($kept | Where-Object { -not $_.there } | ForEach-Object p)
  $onPath = (Machine-Path) -split ';' -contains $Prog
  $ok = [bool]$gone -and ($sc.code -eq 1060) -and ($rules.Count -eq 0) -and ([string]$now -eq [string]$wtkBefore) -and (-not $ours) -and ($lost.Count -eq 0) -and (-not $onPath)
  Report 'uninstall' $ok "Program Files\PosHub removed: $([bool]$gone); sc query exit $($sc.code) (1060 = no service); 'POS Hub*' rules left: $($rules.Count); WaitToKillServiceTimeout '$now' (before '$wtkBefore'); HKLM\SOFTWARE\PosHub left: $ours; ProgramData kept, missing: [$($lost -join ', ')]; still on PATH: $onPath"
}

# ------------------------------------------------------------------------- reinstall over the kept data (L12 part)
Check 'reinstall' {
  $cfgBefore = Get-Content (Join-Path $Home_ 'config.json') -Raw
  $r = Run-Setup 'reinstall' @('/OPENS=09:00', '/CLOSES=22:00', '/PRIVATE=0') $Setup2
  $cfgAfter = Get-Content (Join-Path $Home_ 'config.json') -Raw
  $svc = Get-CimInstance Win32_Service -Filter "Name='PosHub'"
  $h = Wait-Until { $x = Health; if ($x -and $x.data.hub_version -eq $Version2) { $x } else { $null } } 180000 1000
  $seedLine = @(Install-Lines | Where-Object { $_ -match 'Seed config and hub build' }) | Select-Object -Last 1
  $prev = Test-Path (Join-Path $Prog 'launcher.prev')
  $mjs = (Hash-Of (Join-Path $Prog 'launcher\launcher.mjs')) -eq $Pkg2Launcher
  $current = (Json-File (Join-Path $Home_ 'app\current.json')).version
  $wu = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -ErrorAction SilentlyContinue
  $ok = ($r.code -eq 0) -and ($cfgBefore -eq $cfgAfter) -and ($seedLine -match ' GREEN ') -and ($svc.StartName -eq 'NT SERVICE\PosHub') -and ($svc.State -eq 'Running') -and [bool]$h -and (-not $prev) -and $mjs -and ($current -eq $Version2) -and ($wu.ActiveHoursStart -eq 11) -and ($wu.ActiveHoursEnd -eq 3)
  Report 'reinstall' $ok "build 2 installer over kept ProgramData exit $($r.code); config.json unchanged: $($cfgBefore -eq $cfgAfter) ($seedLine); service $($svc.State) as $($svc.StartName); /health 0.2.0: $([bool]$h); app\current.json $current; launcher = build 2's: $mjs; launcher.prev: $prev; page 09:00-22:00 ignored, active hours from the kept config: $($wu.ActiveHoursStart)-$($wu.ActiveHoursEnd)"
}

# ------------------------------------------------------------------------------- BR-42: the release form (no /DAllowTest)
$ReleaseVersion = (Get-Content (Join-Path $ReleasePkg 'manifest.json') -Raw | ConvertFrom-Json).version
$CloudPort = 18099
$cloud = $null
$Spike = $PSScriptRoot
function Hub-Log([int]$Tail = 60) {
  $f = @(Get-ChildItem (Join-Path $Home_ 'logs') -Filter 'pos-hub-service.*.log' -ErrorAction SilentlyContinue | ForEach-Object FullName)
  return (($f | ForEach-Object { Get-Content $_ -Tail $Tail -ErrorAction SilentlyContinue }) -join "`n")
}
function Hub-Log-All() {
  $f = @(Get-ChildItem (Join-Path $Home_ 'logs') -Filter 'pos-hub-service.*.log' -ErrorAction SilentlyContinue | ForEach-Object FullName)
  return (($f | ForEach-Object { Get-Content $_ -Raw -ErrorAction SilentlyContinue }) -join "`n")
}
function Config-Edit([scriptblock]$Change) {
  $path = Join-Path $Home_ 'config.json'
  $cfg = Get-Content $path -Raw | ConvertFrom-Json
  & $Change $cfg
  # the content only: the file keeps its A8 ACL
  [IO.File]::WriteAllText($path, ($cfg | ConvertTo-Json -Depth 10))
}
function Own-IPv4() {
  return @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object IPAddress) | Select-Object -First 1
}
function Ready-Health([int]$TimeoutMs = 180000) {
  return Wait-Until { $x = Health; if ($x -and $x.data.status -eq 'ready' -and $x.data.provisioned) { $x } else { $null } } $TimeoutMs 1000
}
# the real setup path (src/setup/provision.ts): /setup/provision on the setup-phase hub; the hub exits 3, WinSW starts it
# again, provisioned; $null when it did not become ready
function Provision([string]$Code) {
  $setup = Wait-Until { $x = Health; if ($x -and $x.data.status -eq 'setup') { $x } else { $null } } 180000 1000
  if (-not $setup) { return @{ ok = $false; why = 'no setup phase in 180 s'; health = (Health) } }
  $ip = Own-IPv4
  $body = @{ registration_code = $Code; guest_network_cidrs = @('10.254.0.0/24'); advertised_host = $ip } | ConvertTo-Json -Compress
  $resp = $null
  $lost = ''
  try {
    $resp = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:3000/setup/provision' -ContentType 'application/json' -Body $body -TimeoutSec 30
  } catch {
    # run 50465783680: the hub exits 3 right after `reply.send` and the answer can be cut ("forcibly closed"); M13 /
    # 10 §6.4 accept that (the config is already provisioned). Only an HTTP error answer is a failure here.
    if ($_.Exception.Response) { return @{ ok = $false; why = "POST /setup/provision: $($_.Exception.Message) $($_.ErrorDetails.Message)"; health = (Health) } }
    $lost = "the answer was cut by the hub's exit ($($_.Exception.Message))"
  }
  $h = Ready-Health
  $branch = if ($resp) { $resp.data.branch_id } else { $h.data.branch_id }
  return @{ ok = [bool]$h -and (-not $resp -or $resp.data.branch_id -eq $h.data.branch_id); why = (@($(if ($h) { '' } else { 'not ready in 180 s' }), $lost) | Where-Object { $_ }) -join '; '; health = $h; branch = $branch; ip = $ip; answer_cut = [bool]$lost }
}
function Pids() {
  return "$((Json-File (Join-Path $Home_ 'run\launcher.json')).pid)/$((Json-File (Join-Path $Home_ 'run\child.json')).pid)"
}
function Check-Row($H, [string]$Id) {
  if (-not $H -or -not $H.data.host_checks) { return $null }
  return @($H.data.host_checks | Where-Object { $_.id -eq $Id }) | Select-Object -First 1
}
# a hub command run by the operator (this elevated Administrator) through pos-hub.cmd with --ask-dir: this script is
# the asker (AD-8): `alive` every 2 s, answer-<n>.json for each question whose key is in $Answers
function Run-Asked([string]$Tag, [string[]]$Arguments, [hashtable]$Answers, [int]$TimeoutMs) {
  $dir = Join-Path $Home_ "run\ask-ci-$Tag"
  Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force $dir | Out-Null
  & icacls.exe $dir /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  $outFile = Join-Path $Out "$Tag.out.log"
  $errFile = Join-Path $Out "$Tag.err.log"
  $quoted = (@($Arguments) + @('--ask-dir', $dir) | ForEach-Object { '"' + $_ + '"' }) -join ' '
  $argLine = '/c ""' + "$Prog\pos-hub.cmd" + '" ' + $quoted + '"'
  $p = Start-Process -FilePath 'cmd.exe' -ArgumentList $argLine -RedirectStandardOutput $outFile -RedirectStandardError $errFile -PassThru -NoNewWindow
  $null = $p.Handle
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $n = 1
  $seen = [System.Collections.Generic.List[object]]::new()
  $result = $null
  $beat = 0
  while (-not $p.HasExited -and $sw.ElapsedMilliseconds -lt $TimeoutMs) {
    $beat += 1
    [IO.File]::WriteAllText((Join-Path $dir 'alive'), [string]$beat)
    $r = Json-File (Join-Path $dir 'result.json')
    if ($r) { $result = $r }
    $q = Read-Question (Join-Path $dir "question-$n.json")
    if ($q) {
      $key = ([string]$q.id) -replace '-[0-9a-f]+$', ''
      $value = $Answers[$key]
      if ($null -ne $value) {
        $tmp = Join-Path $dir "answer-$n.json.tmp"
        [IO.File]::WriteAllText($tmp, (@{ id = [string]$q.id; value = [string]$value } | ConvertTo-Json -Compress))
        Move-Item -Force $tmp (Join-Path $dir "answer-$n.json")
      }
      $seen.Add([pscustomobject]@{ n = $n; key = $key; type = $q.type; answered = ($null -ne $value) })
      $n += 1
    }
    Start-Sleep -Milliseconds 500
  }
  $timedOut = -not $p.HasExited
  if ($timedOut) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  $p.WaitForExit()
  $r = Json-File (Join-Path $dir 'result.json')
  if ($r) { $result = $r }
  $text = ((Get-Content $outFile -Raw -ErrorAction SilentlyContinue) + "`n" + (Get-Content $errFile -Raw -ErrorAction SilentlyContinue)).Trim()
  $last = @($text -split "`r?`n" | Where-Object { $_.Trim().StartsWith('{') }) | Select-Object -Last 1
  Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
  return @{ code = $p.ExitCode; out = $text; last = $last; result = $result; questions = $seen; timed_out = $timedOut; ms = $sw.ElapsedMilliseconds }
}

Check 'release-install' {
  # a clean PC: the test install removed (unins000), then its kept ProgramData\PosHub too
  $unins = Join-Path $Prog 'unins000.exe'
  if (Test-Path $unins) { Start-Process -FilePath $unins -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$(Join-Path $Out 'uninstall-test.log')") -Wait }
  $gone = Wait-Until { -not (Test-Path $Prog) } 180000 1000
  Remove-Item -Recurse -Force $Home_ -ErrorAction SilentlyContinue
  $clean = -not (Test-Path $Home_)
  $script:install = Run-Setup 'release-install' @('/OPENS=11:30', '/CLOSES=02:15', '/PRIVATE=1') $ReleaseSetup
  $lines = Install-Lines
  $red = @($lines | Where-Object { $_ -match ' (RED|SKIPPED) ' })
  $m = Json-File (Join-Path $ReleasePkg 'manifest.json')
  $svc = Get-CimInstance Win32_Service -Filter "Name='PosHub'"
  $h = Wait-Until { $x = Health; if ($x -and $x.data.status -eq 'setup') { $x } else { $null } } 180000 1000
  $procs = Hub-Processes
  $child = @($procs | Where-Object { $_.name -eq 'pos-hub.exe' -and $_.path -like "$Home_\app\$ReleaseVersion\*" })
  $seedLine = @($lines | Where-Object { $_ -match 'Seed config and hub build' }) | Select-Object -Last 1
  $ok = [bool]$gone -and $clean -and ($script:install.code -eq 0) -and ($red.Count -eq 0) -and (-not $m.test) -and ($svc.StartName -eq 'NT SERVICE\PosHub') -and ($svc.State -eq 'Running') -and
    $h -and ($h.data.hub_version -eq $ReleaseVersion) -and ($child.Count -ge 1) -and ($child[0].owner -eq 'NT SERVICE\PosHub') -and ($seedLine -match ' GREEN ') -and ($seedLine -notmatch 'allow-test')
  $lines | ForEach-Object { Write-Host $_ }
  Report 'release-install' $ok "test install removed: $([bool]$gone), ProgramData clean: $clean; release installer (no /DAllowTest) of $ReleaseVersion (manifest test: $($m.test), build $($m.build)) exit $($script:install.code) in $($script:install.ms) ms; red/skipped: $($red -join ' ; '); seed: $seedLine; service $($svc.State) as $($svc.StartName); hub child $(($child | ForEach-Object { "$($_.owner) $($_.path)" }) -join '; '); /health $(if ($h) { $h.data | ConvertTo-Json -Compress -Depth 4 } else { 'no setup answer in 180 s' })"
}

$prov = $null
Check 'release-provision' {
  New-Item -ItemType Directory -Force (Join-Path $Out 'cloud') | Out-Null
  $script:cloud = Start-Process -FilePath 'node' -ArgumentList @((Join-Path $Spike 'fake-cloud.mjs'), [string]$CloudPort) -RedirectStandardOutput (Join-Path $Out 'cloud\cloud.out.log') -RedirectStandardError (Join-Path $Out 'cloud\cloud.err.log') -PassThru -NoNewWindow
  $up = Wait-Until { try { Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$CloudPort/" -TimeoutSec 2 | Out-Null; $true } catch { if ($_.Exception.Response) { $true } else { $null } } } 30000 500
  $noStick = @(Get-Volume -FileSystemLabel POSBACKUP -ErrorAction SilentlyContinue).Count -eq 0
  $stopped = Stop-Hub
  Config-Edit { param($c) $c.cloud_base_url = "http://127.0.0.1:$CloudPort" }
  Start-Service PosHub
  $script:prov = Provision 'CB0000000001'
  $p = $script:prov
  # A22a / BR-1: no pair yet -> the boot backup runs at once: the local pair, then the USB copy (no stick)
  $local = Wait-Until { $x = Health; if ($x -and $x.data.last_backup.local_at) { $x } else { $null } } 180000 1000
  $pidsAt = Pids
  Start-Sleep -Seconds 30
  $after = Health
  $svc = Get-CimInstance Win32_Service -Filter "Name='PosHub'"
  $pairs = @(Get-ChildItem (Join-Path $Home_ 'backups') -Filter '*.sqlite.enc' -ErrorAction SilentlyContinue)
  $cfgs = @(Get-ChildItem (Join-Path $Home_ 'backups') -Filter '*.config.enc' -ErrorAction SilentlyContinue)
  $serving = $after -and ($after.data.status -eq 'ready') -and ($svc.State -eq 'Running') -and ((Pids) -eq $pidsAt)
  $ok = [bool]$up -and $noStick -and $stopped -and $p.ok -and [bool]$local -and ($pairs.Count -ge 1) -and ($cfgs.Count -ge 1) -and $serving -and ($null -eq $after.data.last_backup.usb_at)
  Report 'release-provision' $ok "stand-in cloud up: $([bool]$up); no POSBACKUP volume: $noStick; setup path -> provisioned: $($p.ok) $($p.why) (branch $($p.branch), advertised $($p.ip)); boot backup local_at $($local.data.last_backup.local_at), usb_at $($after.data.last_backup.usb_at); pairs in backups: $($pairs.Count) / $($cfgs.Count); 30 s later still serving with the same launcher/child PIDs ($pidsAt -> $(Pids)): $([bool]$serving); /health $(if ($after) { $after.data | ConvertTo-Json -Compress -Depth 4 } else { 'none' }); hub log: $(if (-not $ok) { Hub-Log 40 })"
}

# BR-42 / BR-20: a backup due and no stick -> BackupFailed usb not_found, recorded, no crash, the hub keeps serving.
# A restart makes the host checks run at once (else every 10 min) and shows that boot does not try again (6 h, A22a).
Check 'backup-no-stick' {
  $before = Health
  $stopped = Stop-Hub
  Start-Service PosHub
  $h = Wait-Until { $x = Ready-Health 120000; if ($x -and (Check-Row $x 'backup_age_usb')) { $x } else { $null } } 180000 2000
  $usb = Check-Row $h 'backup_age_usb'
  $loc = Check-Row $h 'backup_age_local'
  $log = Hub-Log-All
  $crash = $log -match 'uncaughtException|unhandledRejection|backup\.run_failed'
  $again = ($h.data.last_backup.local_at -ne $before.data.last_backup.local_at)
  $ok = $stopped -and [bool]$h -and ($usb.detail -match 'failed: not_found') -and ($loc.detail -notmatch 'never|failed') -and ($null -eq $h.data.last_backup.usb_at) -and (-not $crash) -and (-not $again)
  Report 'backup-no-stick' $ok "as NT SERVICE\PosHub: backup_age_usb $($usb.level) '$($usb.detail)'; backup_age_local $($loc.level) '$($loc.detail)'; last_backup $($h.data.last_backup | ConvertTo-Json -Compress); boot backed up again: $again; crash / backup.run_failed in the service log: $crash"
}

# BR-42 / BR-25 / BR-37: the operator runs a restore with a well-formed key that is not this hub's, against the running
# service; it is refused and the service runs afterwards (with or without a stop in between)
Check 'restore-wrong-key' {
  $before = Health
  $pair = @(Get-ChildItem (Join-Path $Home_ 'backups') -Filter '*.sqlite.enc' | Sort-Object Name) | Select-Object -Last 1
  $cfg = if ($pair) { $pair.FullName -replace '\.sqlite\.enc$', '.config.enc' } else { '' }
  $wrong = (& node --experimental-strip-types (Join-Path $Spike 'random-key-code.mjs') | Out-String).Trim()
  $wellFormed = $wrong -match '^([0-9A-Z]{4}-){13}[0-9A-Z]{4}$'
  $r = Run-Asked 'restore-wrong-key' @('restore', $pair.FullName, $cfg) @{ key = $wrong } 300000
  $running = Wait-Until { if ((Get-Service PosHub).Status -eq 'Running') { $true } else { $null } } 150000 1000
  $h = Ready-Health 180000
  $journal = Test-Path (Join-Path $Home_ 'run\restore-in-progress')
  $op = Test-Path (Join-Path $Home_ 'run\operator.json')
  $asked = @($r.questions | Where-Object { $_.key -eq 'key' -and $_.type -eq 'secret' -and $_.answered }).Count -eq 1
  $res = $r.result
  $ok = [bool]$pair -and $wellFormed -and $asked -and ($r.code -ne 0) -and (-not $r.timed_out) -and $res -and ($res.ok -eq $false) -and ([string]$res.outcome -match '^restore_') -and
    [bool]$running -and [bool]$h -and ($h.data.branch_id -eq $before.data.branch_id) -and (-not $journal) -and (-not $op)
  Report 'restore-wrong-key' $ok "pair $($pair.Name); key well-formed: $wellFormed; questions: $(($r.questions | ForEach-Object { "#$($_.n) $($_.key) $($_.type) answered $($_.answered)" }) -join ' ; '); exit $($r.code) in $($r.ms) ms (timed out $($r.timed_out)); result.json $($res | ConvertTo-Json -Compress); last line $($r.last); service Running afterwards: $([bool]$running); /health ready, same branch: $([bool]$h) $($h.data.branch_id); restore journal left: $journal; operator.json left: $op$(if (-not $ok) { "; output: $($r.out)" })"
}

# BR-42: a USB backup as NT SERVICE\PosHub onto a POSBACKUP volume (exFAT VHD attached with diskpart), Write-VolumeCache
# included. A fresh hub (setup again, provisioned again) so its boot backup is due on both destinations.
Check 'usb-stick' {
  $vhd = Join-Path $env:RUNNER_TEMP 'posbackup.vhdx'
  $dp = Join-Path $env:RUNNER_TEMP 'posbackup-attach.txt'
  Set-Content -Encoding ascii $dp @("create vdisk file=`"$vhd`" maximum=256 type=expandable", "select vdisk file=`"$vhd`"", 'attach vdisk', 'create partition primary', 'format fs=exfat label=POSBACKUP quick', 'assign letter=P')
  $dpOut = (& diskpart.exe /s $dp | Out-String)
  $vol = Wait-Until { @(Get-Volume -FileSystemLabel POSBACKUP -ErrorAction SilentlyContinue | Where-Object { $_.DriveLetter }) | Select-Object -First 1 } 30000 1000
  if (-not $vol) {
    Report 'usb-stick' $false "this runner gave no POSBACKUP volume (diskpart: $($dpOut -replace '\s+', ' ')): the USB backup as the service account, Write-VolumeCache included, stays a live check (§13.3, review 2 live check 1)" -Live
    return
  }
  $volFacts = "volume $($vol.DriveLetter): $($vol.FileSystem) '$($vol.FileSystemLabel)' type $($vol.DriveType)"
  $stopped = Stop-Hub
  Config-Edit { param($c) foreach ($n in 'provisioned', 'advertised_host', 'guest_network_cidrs', 'setup_attempt_id', 'backup_encryption_key') { $c.PSObject.Properties.Remove($n) } }
  Get-ChildItem (Join-Path $Home_ 'data') -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
  Get-ChildItem (Join-Path $Home_ 'backups') -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
  Start-Service PosHub
  $p = Provision 'CB0000000002'
  $h = Wait-Until { $x = Health; if ($x -and $x.data.last_backup.usb_at) { $x } else { $null } } 240000 1000
  $files = @(Get-ChildItem "$($vol.DriveLetter):\pos-backups" -File -ErrorAction SilentlyContinue | ForEach-Object Name)
  $pairOk = (@($files | Where-Object { $_ -like '*.sqlite.enc' }).Count -ge 1) -and (@($files | Where-Object { $_ -like '*.config.enc' }).Count -ge 1) -and (@($files | Where-Object { $_ -like '*.new' }).Count -eq 0)
  $log = Hub-Log-All
  $flushLines = @($log -split "`r?`n" | Where-Object { $_ -match 'flush|VolumeCache' }) | Select-Object -Last 5
  # the host checks right after a restart: the USB row and an amber flush line if Write-VolumeCache was refused (BR-35)
  $stopped2 = Stop-Hub
  Start-Service PosHub
  $h2 = Wait-Until { $x = Ready-Health 120000; if ($x -and (Check-Row $x 'backup_age_usb')) { $x } else { $null } } 180000 2000
  $usb = Check-Row $h2 'backup_age_usb'
  $amber = @($h2.data.host_checks | Where-Object { $_.detail -match 'not flushed' } | ForEach-Object { "$($_.id) $($_.level) $($_.detail)" })
  $ok = $stopped -and $p.ok -and [bool]$h -and $pairOk -and $stopped2 -and ($usb.detail -notmatch 'failed|never')
  Report 'usb-stick' $ok "$volFacts; fresh hub provisioned: $($p.ok) $($p.why); USB backup as NT SERVICE\PosHub: usb_at $($h.data.last_backup.usb_at); on the stick: [$($files -join ', ')]; after a restart backup_age_usb $($usb.level) '$($usb.detail)'; Write-VolumeCache (fsync + flush after the rename, A22): $(if ($amber.Count -eq 0) { 'no failure recorded' } else { 'refused' }); flush warnings: [$($amber -join ' ; ')]; log lines on flush: [$($flushLines -join ' / ')]$(if (-not $ok) { "; hub log: $(Hub-Log 40)" })"
  Set-Content -Encoding ascii $dp @("select vdisk file=`"$vhd`"", 'detach vdisk')
  & diskpart.exe /s $dp | Out-Null
}

# BR-42: the release installer again (repair, upgrade mode) on the running provisioned hub, silent: no /ANSWERS and no
# /ASKEXTERNAL in this form (BR-31), so the only unattended path is the I-3 question files, which Setup answers with each
# question's default; this script records every question it sees and Setup's line
Check 'release-repair' {
  $before = Ready-Health 60000
  $askBefore = @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue | ForEach-Object FullName)
  $log = Join-Path $Out 'setup-release-repair.log'
  $p = Start-Process -FilePath $ReleaseSetup -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$log") -PassThru
  $null = $p.Handle
  $seen = [System.Collections.Generic.List[string]]::new()
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not $p.HasExited -and $sw.ElapsedMilliseconds -lt 600000) {
    foreach ($d in @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notin $askBefore })) {
      foreach ($f in @(Get-ChildItem $d.FullName -Filter 'question-*.json' -ErrorAction SilentlyContinue)) {
        $q = Read-Question $f.FullName
        if ($q) { $k = "$($f.Name) $(([string]$q.id) -replace '-[0-9a-f]+$', '') $($q.type) default '$($q.default)'"; if (-not $seen.Contains($k)) { $seen.Add($k) } }
      }
    }
    Start-Sleep -Milliseconds 200
  }
  if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  $p.WaitForExit()
  $line = Upgrade-Line
  $r = Result-Of-Line $line
  $setupLog = if (Test-Path $log) { Get-Content $log -Raw } else { '' }
  $noTestSwitch = $setupLog -notmatch '/ASKEXTERNAL|answered by another process'
  $h = Ready-Health 180000
  $svc = Get-CimInstance Win32_Service -Filter "Name='PosHub'"
  $ok = ($p.ExitCode -eq 0) -and $r -and ($r.ok -eq $true) -and ($line -match ' GREEN ') -and $noTestSwitch -and [bool]$h -and ($h.data.branch_id -eq $before.data.branch_id) -and ($h.data.hub_version -eq $ReleaseVersion) -and ($svc.StartName -eq 'NT SERVICE\PosHub')
  Report 'release-repair' $ok "release installer again on the provisioned hub: exit $($p.ExitCode) in $($sw.ElapsedMilliseconds) ms; questions seen in the I-3 folder: [$($seen -join ' ; ')]; install.log: $line; /health ready, same branch, $ReleaseVersion`: $([bool]$h); service as $($svc.StartName)"
}
if ($cloud -and -not $cloud.HasExited) { Stop-Process -Id $cloud.Id -Force -ErrorAction SilentlyContinue }

# ------------------------------------------------------------------------------------------------------- summary
Copy-Item (Join-Path $Home_ 'logs\install.log') $Out -ErrorAction SilentlyContinue
Get-ChildItem (Join-Path $Home_ 'logs') -Filter '*.log' -ErrorAction SilentlyContinue | Copy-Item -Destination $Out -ErrorAction SilentlyContinue
$results | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $Out 'results.json')
foreach ($f in @(Get-ChildItem $Out -Filter '*.log')) {
  if (-not $f) { continue }
  Write-Host "::group::$($f.Name)"
  Get-Content $f.FullName | Where-Object { $_ -notmatch 'answer|ANSWERS' } | ForEach-Object { Write-Host $_ }
  Write-Host '::endgroup::'
}
$summary = ($results | ForEach-Object { "$($_.status) $($_.id)" }) -join ', '
Write-Host "::notice title=windows-installer::$summary"
foreach ($f in @($results | Where-Object status -eq 'FAIL' | Select-Object -First 9)) { Write-Host "::error title=INSTALLER $($f.id)::$(($f.detail -replace '\s+', ' ').Substring(0, [Math]::Min(900, ($f.detail -replace '\s+', ' ').Length)))" }
if ($env:GITHUB_STEP_SUMMARY) {
  "| check | result | detail |`n|---|---|---|" | Out-File -Append -Encoding utf8 $env:GITHUB_STEP_SUMMARY
  $results | ForEach-Object { "| $($_.id) | $($_.status) | $(($_.detail -replace '\|', '/') -replace '\s+', ' ') |" } | Out-File -Append -Encoding utf8 $env:GITHUB_STEP_SUMMARY
}
if (@($results | Where-Object status -eq 'FAIL').Count -gt 0) { exit 1 }
exit 0
