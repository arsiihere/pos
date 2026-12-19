# 10 §6.4 I-1 / I-2 / I-3 / uninstall, A6a, A6d, A6f, A6h, A8, A9, A9b, A9c, U10, U11, T24 on a GitHub Windows runner
# (Administrator), with the REAL launcher of two `package-hub.mjs win32 --test` packages (build 1, build 2):
# install build 1 (the service runs `launcher run`), checks; the build 2 installer in upgrade mode runs the real
# `launcher upgrade` (the service stopped first, so it asks its real "not answering" question): once answered by this
# script writing answer-<n>.json (/ASKEXTERNAL=1), once by the installer itself (/ANSWERS); uninstall, checks;
# reinstall over the kept data. v0.22: upgrade-acl (BR-27, the A8 step in upgrade mode) and operator-busy (BR-31).
# Every check prints `INSTALLER <id> PASS|FAIL <detail>`; the run fails if any FAILs.
#   pwsh windows-installer.ps1 -Setup <0.1.0.exe> -Setup2 <0.2.0.exe> -Pkg1 <dir> -Pkg2 <dir> -HoursTest <exe> -Cases <txt> -Pin <sha> -Out <dir>
param(
  [Parameter(Mandatory = $true)][string]$Setup,
  [Parameter(Mandatory = $true)][string]$Setup2,
  [Parameter(Mandatory = $true)][string]$Pkg1,
  [Parameter(Mandatory = $true)][string]$Pkg2,
  [Parameter(Mandatory = $true)][string]$HoursTest,
  [Parameter(Mandatory = $true)][string]$Cases,
  [Parameter(Mandatory = $true)][string]$Pin,
  [Parameter(Mandatory = $true)][string]$Out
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

function Report([string]$Id, [bool]$Ok, [string]$Detail) {
  $status = if ($Ok) { 'PASS' } else { 'FAIL' }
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
      if ($dir) { $aclText = (& icacls.exe $dir | Out-String) }
    }
    if ($dir) {
      $la = Join-Path $dir 'launcher-alive'
      if (Test-Path $la) { $t = (Get-Content $la -Raw -ErrorAction SilentlyContinue); if ($t) { [void]$launcherAlive.Add($t) } }
      $r = Json-File (Join-Path $dir 'result.json')
      if ($r) { $results = @($r) }
      $q = Read-Question (Join-Path $dir "question-$n.json")
      if ($q) {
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
  $r = $u.result
  $ok = $stopped -and ($u.code -eq 0) -and (-not $u.timed_out) -and $q1 -and $q1.shape -and ($q1.type -eq 'choice') -and ($q1.default -eq 'yes') -and ($q1.choices -eq 'yes/no') -and ($q1.answered -eq 'yes') -and
    ($u.questions.Count -eq 1) -and ($line -match ' GREEN ') -and ($line -match '"outcome":"installed"') -and ($line -match '"ok":true') -and $aclOk -and ($askLeft.Count -eq 0) -and
    ($current -eq $Version2) -and $h -and ($h.data.status -eq 'setup') -and (-not $up) -and (-not $op) -and $committed -and $mjs -and $prevMjs -and $prevNode -and
    ($svc.State -eq 'Running') -and ($svc.StartName -eq 'NT SERVICE\PosHub') -and ($lj.version -eq $Version2) -and ($u.launcher_alive -ge 1)
  Report 'upgrade' $ok "service stopped first: $stopped; $Setup2 exit $($u.code) in $($u.ms) ms (timed out: $($u.timed_out)); questions: $(($u.questions | ForEach-Object { "#$($_.n) $($_.key) $($_.type) [$($_.choices)] default $($_.default) shape-ok $($_.shape) answered '$($_.answered)'" }) -join ' ; '); launcher-alive values seen: $($u.launcher_alive); result.json seen by the test: $($r | ConvertTo-Json -Compress); install.log: $line; ask folder ACL Administrators only: $aclOk; ask folders left: $($askLeft.Count); app\current.json $current, COMMITTED $committed; /health $(if ($h) { $h.data | ConvertTo-Json -Compress } else { 'no 0.2.0' }); upgrade.json left: $up; operator.json left: $op; launcher = build 2's: $mjs; launcher.prev = build 1's: $prevMjs (node $prevNode); run\launcher.json $($lj | ConvertTo-Json -Compress); service $($svc.State) as $($svc.StartName)"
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
