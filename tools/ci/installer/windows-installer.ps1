# 10 §6.4 I-1 / I-2 / uninstall, A8, A9, A9b, A9c, A6d, A6h, U10, U11, T24 on a GitHub Windows runner (Administrator).
# Runs the compiled PosHubSetup.exe silently against a `package-hub.mjs --test` package whose launcher.mjs is
# tools/ci/installer/stub-launcher.mjs: install, checks, upgrade mode through the question files, uninstall, checks,
# reinstall over the kept data. Every check prints `INSTALLER <id> PASS|FAIL <detail>`; the run fails if any FAILs.
#   pwsh tools/ci/installer/windows-installer.ps1 -Setup <PosHubSetup-x.exe> -HoursTest <hours-test.exe> -Cases <txt> -Out <dir>
param(
  [Parameter(Mandatory = $true)][string]$Setup,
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
$StubLog = Join-Path $Home_ 'ci-stub\log.jsonl'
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
function Stub-Events([string]$Mode, [string]$Event) {
  if (-not (Test-Path $StubLog)) { return @() }
  return @(Get-Content $StubLog | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $_.mode -eq $Mode -and $_.event -eq $Event })
}
function Run-Setup([string]$Tag, [string[]]$Extra) {
  $log = Join-Path $Out "setup-$Tag.log"
  $args_ = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$log") + $Extra
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath $Setup -ArgumentList $args_ -Wait -PassThru
  return @{ code = $p.ExitCode; ms = $sw.ElapsedMilliseconds; log = $log }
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
  $current = (Get-Content (Join-Path $Home_ 'app\current.json') -Raw | ConvertFrom-Json).version
  Report 'layout' (($missing.Count -eq 0) -and ($hash -eq $Pin) -and (-not $prev) -and ($incoming.Count -eq 1) -and $current) "Program Files\PosHub missing: [$($missing -join ', ')]; WinSW sha256 $hash (pin $Pin); launcher.prev after a first install: $prev; incoming: [$($incoming -join ', ')]; app\current.json $current"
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
  $h = Wait-Until { Health } 120000 1000
  $start = @(Stub-Events 'run' 'start') | Select-Object -Last 1
  $ok = $h -and ($h.data.status -eq 'setup' -or $h.status -eq 'setup') -and ($start.whoami -eq 'nt service\poshub')
  Report 'hub-runs' ([bool]$ok) "the service ran the launcher as '$($start.whoami)' with config $($start.config); the packaged hub answers /health: $(if ($h) { ($h | ConvertTo-Json -Compress -Depth 4).Substring(0, [Math]::Min(200, ($h | ConvertTo-Json -Compress -Depth 4).Length)) } else { 'no answer in 120 s' })"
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
  $cfg = Get-Content (Join-Path $Home_ 'config.json') -Raw | ConvertFrom-Json
  $inst = @(Stub-Events 'install' 'install') | Select-Object -Last 1
  $wu = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -ErrorAction SilentlyContinue
  $ok = ($cfg.opening_hours.opens -eq 11) -and ($cfg.opening_hours.closes -eq 3) -and ($cfg.maintenance_hour -eq 4) -and
    ($null -eq $cfg.advertised_host) -and ($null -eq $cfg.provisioned) -and ($inst.seed.opening_hours.opens -eq 11) -and $inst.allow_test -and
    ($wu.SetActiveHours -eq 1) -and ($wu.ActiveHoursStart -eq 11) -and ($wu.ActiveHoursEnd -eq 3)
  Report 'seed-and-hours' $ok "page 11:30-02:15 -> launcher install --seed $($inst.seed | ConvertTo-Json -Compress) (allow-test $($inst.allow_test)); config.json opening_hours $($cfg.opening_hours | ConvertTo-Json -Compress), maintenance_hour $($cfg.maintenance_hour), advertised_host '$($cfg.advertised_host)'; active hours policy $($wu.SetActiveHours) $($wu.ActiveHoursStart)-$($wu.ActiveHoursEnd)"
}

Check 'pos-hub-cmd' {
  $r = Run 'cmd.exe' @('/c', "`"$Prog\pos-hub.cmd`" db-version --x")
  $j = $null
  try { $j = $r.out | ConvertFrom-Json } catch {}
  $onPath = (Machine-Path) -split ';' -contains $Prog
  $ok = $j -and ($j.mode -eq 'cli') -and (($j.args -join ' ') -eq 'db-version --x') -and ($j.POS_HUB_HOME -eq $Home_) -and ($j.POS_HUB_CONFIG -eq (Join-Path $Home_ 'config.json')) -and $onPath
  Report 'pos-hub-cmd' $ok "pos-hub.cmd db-version --x -> exit $($r.code): $($r.out); on the machine PATH: $onPath"
}

# --------------------------------------------------------------------------- repair / upgrade: question files (I-3)
Check 'upgrade' {
  $answers = Join-Path $env:RUNNER_TEMP 'answers.txt'
  $secret = 'S3CRET-TEST-KEY-0001'
  Set-Content -Encoding ascii $answers @('yes', $secret)
  $u = Run-Setup 'upgrade' @("/ANSWERS=$answers")
  Remove-Item $answers
  $ev = @(Stub-Events 'upgrade' 'upgrade') | Select-Object -Last 1
  $sha = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($secret))).Replace('-', '').ToLower()
  $askLeft = @(Get-ChildItem (Join-Path $Home_ 'run') -Directory -Filter 'ask-*' -ErrorAction SilentlyContinue)
  $aclText = [string]$ev.ask_dir_acl
  $aclOk = ($aclText -match 'BUILTIN\\Administrators:\(OI\)\(CI\)\(F\)') -and ($aclText -notmatch 'NT SERVICE') -and ($aclText -notmatch 'Users') -and ($aclText -notmatch 'SYSTEM')
  $lines = Install-Lines
  $green = @($lines | Where-Object { $_ -match 'GREEN Upgrade \(launcher upgrade\)' })
  $svc = (Get-CimInstance Win32_Service -Filter "Name='PosHub'").State
  $ok = ($u.code -eq 0) -and $ev -and ($ev.q1.value -eq 'yes') -and ($ev.q1.id -like 'stub-upgrade-*') -and ($ev.q2_sha256 -eq $sha) -and $ev.q2_id_repeated -and
    ($ev.q2_deleted_after_read -eq $true) -and ($ev.alive_values_seen -ge 1) -and $aclOk -and ($askLeft.Count -eq 0) -and ($green.Count -ge 1) -and $ev.allow_test
  Report 'upgrade' $ok "second run (an installed hub) exit $($u.code) in $($u.ms) ms; launcher upgrade argv: $($ev.argv -join ' '); choice answer $($ev.q1 | ConvertTo-Json -Compress); secret answer sha256 matches: $($ev.q2_sha256 -eq $sha), id repeated: $($ev.q2_id_repeated), deleted after read: $($ev.q2_deleted_after_read); alive values seen: $($ev.alive_values_seen); ask folder ACL Administrators only: $aclOk ($(($aclText -split "`n" | Select-Object -First 2) -join ' ')); ask folders left: $($askLeft.Count); result shown: $($green -join ' '); service $svc"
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
  $r = Run-Setup 'reinstall' @('/OPENS=09:00', '/CLOSES=22:00', '/PRIVATE=0')
  $cfgAfter = Get-Content (Join-Path $Home_ 'config.json') -Raw
  $svc = Get-CimInstance Win32_Service -Filter "Name='PosHub'"
  $h = Wait-Until { Health } 120000 1000
  $inst = @(Stub-Events 'install' 'install') | Select-Object -Last 1
  $prev = Test-Path (Join-Path $Prog 'launcher.prev')
  $wu = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -ErrorAction SilentlyContinue
  $ok = ($r.code -eq 0) -and ($cfgBefore -eq $cfgAfter) -and $inst.had_config -and ($svc.StartName -eq 'NT SERVICE\PosHub') -and ($svc.State -eq 'Running') -and [bool]$h -and (-not $prev) -and ($wu.ActiveHoursStart -eq 11) -and ($wu.ActiveHoursEnd -eq 3)
  Report 'reinstall' $ok "install over kept ProgramData exit $($r.code); config.json unchanged: $($cfgBefore -eq $cfgAfter) (the launcher saw a config: $($inst.had_config)); service $($svc.State) as $($svc.StartName); /health: $([bool]$h); launcher.prev: $prev; page 09:00-22:00 ignored, active hours from the kept config: $($wu.ActiveHoursStart)-$($wu.ActiveHoursEnd)"
}

# ------------------------------------------------------------------------------------------------------- summary
Copy-Item (Join-Path $Home_ 'logs\install.log') $Out -ErrorAction SilentlyContinue
Copy-Item $StubLog $Out -ErrorAction SilentlyContinue
Get-ChildItem (Join-Path $Home_ 'logs') -Filter '*.log' -ErrorAction SilentlyContinue | Copy-Item -Destination $Out -ErrorAction SilentlyContinue
$results | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $Out 'results.json')
foreach ($f in @(Get-ChildItem $Out -Filter '*.log') + @(Get-Item (Join-Path $Out 'log.jsonl') -ErrorAction SilentlyContinue)) {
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
