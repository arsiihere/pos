; 10 §6.4 I-2 (U4): the POS Hub installer for Windows, per machine, fixed AppId. Built on the pilot box until P2:
;   iscc /DPackageDir=<pos-hub-0.n.0-win32-x64 folder> /DWinSW=<WinSW-x64.exe v2.12.0> /DAppVersion=0.n.0 PosHubSetup.iss
;   (/DAllowTest=1 only for a `package-hub.mjs --test` package: passes --allow-test to the launcher, A6f / A10)
; The package folder (package-hub.mjs) holds the hub build (A7), its Node binary `pos-hub.exe` and the launcher
; `launcher\launcher.mjs`; the launcher is installed as {app}\launcher\ = launcher.mjs + that Node copy named
; pos-hub-launcher.exe (A6d, §3.3, the same two files as src/launcher/install.ts installLauncher()).
; Two modes, chosen at start:
;   * install (no PosHub service with an app\current.json): pages "Opening hours" and "Time and network", then the
;     I-2 steps 3-5 ("must" steps stop at the first failure; best-effort steps are logged and shown amber), last page
;     with every step, restart of the PC asked.
;   * repair / upgrade (an installed hub): unpacks the package to <home>\incoming\<version>\ and hands over to
;     `launcher upgrade <package> --ask-dir run\ask-<id>\` (I-3), started without waiting; shows each question file,
;     writes the answers, keeps `alive` fresh, shows result.json. Every upgrade rule lives in the launcher.
; The config is never written from here: the seed goes through `launcher install --seed` (A9, A9a).
; Silent use (tests, support): /OPENS=HH:MM /CLOSES=HH:MM /TZ=<time zone id> /PRIVATE=0|1. Only in a /DAllowTest=1
; build (v0.22 BR-31; never in the shipped installer, so no answer file with a key is ever asked for), in upgrade mode:
; /ANSWERS=<file> (one answer `value` per line, in question order; a question without one takes its default, else
; none), or /ASKEXTERNAL=1 (no answer written here: another Administrator process writes `answer-<n>.json` into the
; ask folder, e.g. the CI test; `alive` is kept fresh meanwhile).
; Upgrade mode runs the A8 permissions step first too (v0.22 BR-27: a PosHub folder copied in by RB-7 §2 gets A8's
; rights; the step can be repeated). Setup notices the launcher process ending (`launcher-exit` in the ask folder,
; written by the cmd wrapper) and, without result.json, shows the last line of logs\upgrade-<id>.log (BR-31: e.g.
; OPERATOR_BUSY reaches the person).
; Question files (AD-8): question-<n>.json { n, id, type, text, choices?: [{ value, text }], default? };
; answer-<n>.json { id, value }; result.json { ok, outcome, text, at }.

#ifndef PackageDir
  #error Define PackageDir, WinSW and AppVersion (see the header of this file)
#endif
#ifndef WinSW
  #error Define WinSW: the path of WinSW-x64.exe v2.12.0 (its sha256 is in winsw.sha256)
#endif
#ifndef AppVersion
  #error Define AppVersion: the package's manifest.json version, e.g. 0.12.0
#endif
#ifdef AllowTest
  #define AllowTestArg " --allow-test"
#else
  #define AllowTestArg ""
#endif

[Setup]
AppId={{6F1C2B7E-4A8D-4E52-9C3B-0B7D5E9A21C4}
AppName=POS Hub
AppVersion={#AppVersion}
AppPublisher=Linecard
DefaultDirName={commonpf64}\PosHub
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
MinVersion=10.0
OutputBaseFilename=PosHubSetup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
SetupLogging=yes
CloseApplications=no
ChangesEnvironment=yes
UninstallDisplayName=POS Hub
WizardStyle=modern

[Files]
; I-2 step 3: WinSW + XML + pos-hub.cmd to Program Files (install mode only: in upgrade mode the service is still
; running and `launcher upgrade` stops it; the launcher itself is copied by the code below from the package, A6d)
Source: "{#WinSW}"; DestDir: "{app}"; DestName: "pos-hub-service.exe"; Flags: ignoreversion; Check: IsFreshInstall
Source: "pos-hub-service.xml"; DestDir: "{app}"; Flags: ignoreversion; Check: IsFreshInstall
Source: "pos-hub.cmd"; DestDir: "{app}"; Flags: ignoreversion; Check: IsFreshInstall
Source: "winsw.sha256"; Flags: dontcopy
; I-3 (HA18-6): the package is unpacked outside {tmp}, so its source survives Setup's exit; kept by the uninstaller
Source: "{#PackageDir}\*"; DestDir: "{commonappdata}\PosHub\incoming\{#AppVersion}"; Flags: ignoreversion recursesubdirs createallsubdirs uninsneveruninstall

[Registry]
; A6h: pos-hub.cmd on the PATH (the machine PATH: Windows has no PATH of the Administrators alone; the hub refuses
; operator commands from anyone but an elevated Administrator, host.isHubOperator)
Root: HKLM; Subkey: "SYSTEM\CurrentControlSet\Control\Session Manager\Environment"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}"; Check: NeedsAddPath

[UninstallDelete]
Type: filesandordirs; Name: "{app}\launcher"
Type: filesandordirs; Name: "{app}\launcher.prev"
Type: dirifempty; Name: "{app}"

[Run]
; I-2 step 5
Filename: "http://localhost:{code:HttpPortText}/setup"; Description: "Open the hub setup page"; Flags: postinstall shellexec nowait skipifsilent; Check: OpenSetupPage

[Code]
#include "opening-hours.iss"

const
  SvcName = 'PosHub';
  AllowTestArg = '{#AllowTestArg}';
  EnvKey = 'SYSTEM\CurrentControlSet\Control\Session Manager\Environment';
  ControlKey = 'SYSTEM\CurrentControlSet\Control';
  OurKey = 'SOFTWARE\PosHub';
  WuPolicyKey = 'SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate';

var
  Fresh: Boolean;
  Home, Incoming, LastOut, StepDetail, AskDir: String;
  Opens, Closes, MaintHour, ActStart, ActEnd: Integer;
  WhileOpen, KeptHours, MustFailed, LogReady, UpgradeDone, UpgradeOk, AskAliveOn, DeleteData: Boolean;
  StepNames, StepLevels, StepDetails, TzIds, Answers: TArrayOfString;
  AnswerIdx: Integer;
  HoursPage, TimePage, ResultPage: TWizardPage;
  OpensEdit, ClosesEdit, BrowseEdit: TNewEdit;
  HoursInfo: TNewStaticText;
  TzCombo: TNewComboBox;
  PrivateCheck: TNewCheckBox;
  ResultViewer: TRichEditViewer;
  CurrentTz, UpgradeResult: String;

function SetEnvironmentVariable(lpName, lpValue: String): Boolean; external 'SetEnvironmentVariableW@kernel32.dll stdcall';
function GetTickCount: DWord; external 'GetTickCount@kernel32.dll stdcall';
function SetTimer(hWnd, nIDEvent, uElapse, lpTimerFunc: LongWord): LongWord; external 'SetTimer@user32.dll stdcall';
function KillTimer(hWnd, uIDEvent: LongWord): Boolean; external 'KillTimer@user32.dll stdcall';

// ------------------------------------------------------------------------------------------------------- helpers

function IsFreshInstall: Boolean;
begin
  Result := Fresh;
end;

// runs a program through cmd.exe, output (stdout + stderr) in LastOut; returns the exit code (-1 = not started)
function RunCap(Exe, Args: String): Integer;
var
  Code: Integer;
  S: AnsiString;
  OutFile: String;
begin
  OutFile := AddBackslash(GetTempDir) + 'poshub-setup-out.txt';
  DeleteFile(OutFile);
  if not Exec(ExpandConstant('{cmd}'), '/S /C ""' + Exe + '" ' + Args + ' > "' + OutFile + '" 2>&1"', '', SW_HIDE,
    ewWaitUntilTerminated, Code) then Code := -1;
  LastOut := '';
  if LoadStringFromFile(OutFile, S) then LastOut := Trim(String(S));
  DeleteFile(OutFile);
  Result := Code;
  Log('run ' + Exe + ' ' + Args + ' -> ' + IntToStr(Code) + ': ' + LastOut);
end;

// runs constant PowerShell code (no double quotes in it; A3a style: never a string built from what a person typed,
// except the time-zone id chosen from the system's own list); output in LastOut; 0 = no error
function Ps(Code: String): Integer;
var
  R: Integer;
  S: AnsiString;
  OutFile, Cmd: String;
begin
  OutFile := AddBackslash(GetTempDir) + 'poshub-setup-ps.txt';
  DeleteFile(OutFile);
  Cmd := '$ErrorActionPreference=''Stop''; $c=0; try { $o = & { ' + Code + ' } 2>&1 | Out-String } catch { $o = ($_ | Out-String); $c = 1 }; [IO.File]::WriteAllText(''' + OutFile + ''', [string]$o); exit $c';
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "' + Cmd + '"', '', SW_HIDE, ewWaitUntilTerminated, R) then R := -1;
  LastOut := '';
  if LoadStringFromFile(OutFile, S) then LastOut := Trim(String(S));
  DeleteFile(OutFile);
  Result := R;
  Log('powershell ' + Code + ' -> ' + IntToStr(R) + ': ' + LastOut);
end;

function TwoDigits(N: Integer): String;
begin
  Result := IntToStr(N);
  if Length(Result) < 2 then Result := '0' + Result;
end;

function OneLine(S: String): String;
begin
  Result := S;
  StringChangeEx(Result, #13#10, ' / ', True);
  StringChangeEx(Result, #10, ' / ', True);
  StringChangeEx(Result, #13, ' ', True);
  if Length(Result) > 400 then Result := Copy(Result, 1, 400) + '...';
end;

// ---------------------------------------------------------------------------------- minimal JSON reading / writing

// S[P], or #0 outside the string (no reliance on short-circuit evaluation)
function CharAt(S: String; P: Integer): Char;
begin
  if (P >= 1) and (P <= Length(S)) then Result := S[P] else Result := #0;
end;

function IsSpace(C: Char): Boolean;
begin
  Result := (C = ' ') or (C = #9) or (C = #10) or (C = #13);
end;

// the position of the value of "Key" (after the colon), 0 when absent
function JsonValuePos(S, Key: String): Integer;
var
  P: Integer;
begin
  Result := 0;
  P := Pos('"' + Key + '"', S);
  if P = 0 then Exit;
  P := P + Length(Key) + 2;
  while IsSpace(CharAt(S, P)) do P := P + 1;
  if CharAt(S, P) <> ':' then Exit;
  P := P + 1;
  while IsSpace(CharAt(S, P)) do P := P + 1;
  if P <= Length(S) then Result := P;
end;

function HexVal(C: Char): Integer;
begin
  if (C >= '0') and (C <= '9') then Result := Ord(C) - Ord('0')
  else if (C >= 'a') and (C <= 'f') then Result := Ord(C) - Ord('a') + 10
  else if (C >= 'A') and (C <= 'F') then Result := Ord(C) - Ord('A') + 10
  else Result := 0;
end;

// parses the JSON string starting at S[P] = '"'; P ends after the closing quote
function JsonParseString(S: String; var P: Integer; var Value: String): Boolean;
var
  C: Char;
  Code, I: Integer;
begin
  Result := False;
  Value := '';
  if CharAt(S, P) <> '"' then Exit;
  P := P + 1;
  while P <= Length(S) do
  begin
    C := S[P];
    if C = '"' then
    begin
      P := P + 1;
      Result := True;
      Exit;
    end;
    if C = '\' then
    begin
      P := P + 1;
      if P > Length(S) then Exit;
      C := S[P];
      if C = 'n' then Value := Value + #10
      else if C = 'r' then Value := Value + #13
      else if C = 't' then Value := Value + #9
      else if C = 'b' then Value := Value + #8
      else if C = 'f' then Value := Value + #12
      else if C = 'u' then
      begin
        if P + 4 > Length(S) then Exit;
        Code := 0;
        for I := 1 to 4 do Code := Code * 16 + HexVal(CharAt(S, P + I));
        Value := Value + Chr(Code);
        P := P + 4;
      end
      else Value := Value + C;
    end
    else
      Value := Value + C;
    P := P + 1;
  end;
end;

function JsonHas(S, Key: String): Boolean;
begin
  Result := JsonValuePos(S, Key) > 0;
end;

function JsonStr(S, Key, Def: String): String;
var
  P: Integer;
  V: String;
begin
  Result := Def;
  P := JsonValuePos(S, Key);
  if P = 0 then Exit;
  if JsonParseString(S, P, V) then Result := V;
end;

function JsonInt(S, Key: String; Def: Integer): Integer;
var
  P, Q: Integer;
begin
  Result := Def;
  P := JsonValuePos(S, Key);
  if P = 0 then Exit;
  Q := P;
  if CharAt(S, Q) = '-' then Q := Q + 1;
  while (CharAt(S, Q) >= '0') and (CharAt(S, Q) <= '9') do Q := Q + 1;
  Result := StrToIntDef(Copy(S, P, Q - P), Def);
end;

function JsonTrue(S, Key: String): Boolean;
var
  P: Integer;
begin
  P := JsonValuePos(S, Key);
  Result := (P > 0) and (Copy(S, P, 4) = 'true');
end;

// "Key": [{ "value": "...", "text": "..." }, ...] (AD-8 choices); other members of each object are skipped when
// they are strings; Values[i] / Texts[i] in order
procedure JsonChoices(S, Key: String; var Values, Texts: TArrayOfString);
var
  P, N: Integer;
  K, V, CurValue, CurText: String;
begin
  SetArrayLength(Values, 0);
  SetArrayLength(Texts, 0);
  P := JsonValuePos(S, Key);
  if P = 0 then Exit;
  if CharAt(S, P) <> '[' then Exit;
  P := P + 1;
  N := 0;
  while P <= Length(S) do
  begin
    while IsSpace(CharAt(S, P)) or (CharAt(S, P) = ',') do P := P + 1;
    if CharAt(S, P) <> '{' then Exit;
    P := P + 1;
    CurValue := '';
    CurText := '';
    while P <= Length(S) do
    begin
      while IsSpace(CharAt(S, P)) or (CharAt(S, P) = ',') do P := P + 1;
      if CharAt(S, P) = '}' then
      begin
        P := P + 1;
        Break;
      end;
      if not JsonParseString(S, P, K) then Exit;
      while IsSpace(CharAt(S, P)) do P := P + 1;
      if CharAt(S, P) <> ':' then Exit;
      P := P + 1;
      while IsSpace(CharAt(S, P)) do P := P + 1;
      if not JsonParseString(S, P, V) then Exit;
      if K = 'value' then CurValue := V
      else if K = 'text' then CurText := V;
    end;
    SetArrayLength(Values, N + 1);
    SetArrayLength(Texts, N + 1);
    Values[N] := CurValue;
    if CurText = '' then CurText := CurValue;
    Texts[N] := CurText;
    N := N + 1;
  end;
end;

// ASCII-only JSON string body: quotes, backslashes, control and non-ASCII characters escaped
function JsonEscape(V: String): String;
var
  I: Integer;
  C: Char;
begin
  Result := '';
  for I := 1 to Length(V) do
  begin
    C := V[I];
    if C = '"' then Result := Result + '\"'
    else if C = '\' then Result := Result + '\\'
    else if (Ord(C) < 32) or (Ord(C) > 126) then Result := Result + Format('\u%.4x', [Ord(C)])
    else Result := Result + C;
  end;
end;

function ReadFileText(FileName: String): String;
var
  S: AnsiString;
begin
  Result := '';
  if LoadStringFromFile(FileName, S) then Result := String(S);
end;

function ConfigText: String;
begin
  Result := ReadFileText(Home + '\config.json');
end;

function HttpPort: Integer;
begin
  Result := JsonInt(ConfigText, 'http_port', 3000);
end;

function HttpPortText(Param: String): String;
begin
  Result := IntToStr(HttpPort);
end;

// --------------------------------------------------------------------------------------------- steps and the log

procedure WriteLogLine(Line: String);
begin
  if LogReady then SaveStringToFile(Home + '\logs\install.log', Line + #13#10, True);
end;

procedure AddStep(Name, Level, Detail: String);
var
  N: Integer;
begin
  N := GetArrayLength(StepNames);
  SetArrayLength(StepNames, N + 1);
  SetArrayLength(StepLevels, N + 1);
  SetArrayLength(StepDetails, N + 1);
  StepNames[N] := Name;
  StepLevels[N] := Level;
  StepDetails[N] := OneLine(Detail);
  Log('STEP ' + Level + ' ' + Name + ': ' + StepDetails[N]);
  WriteLogLine(GetDateTimeString('yyyy-mm-dd hh:nn:ss', '-', ':') + ' ' + Uppercase(Level) + ' ' + Name + ': ' + StepDetails[N]);
end;

procedure OpenLog;
var
  I: Integer;
begin
  ForceDirectories(Home + '\logs');
  LogReady := True;
  WriteLogLine(GetDateTimeString('yyyy-mm-dd hh:nn:ss', '-', ':') + ' POS Hub setup {#AppVersion}: ' + IntToStr(GetArrayLength(StepNames)) + ' check(s) before the install');
  for I := 0 to GetArrayLength(StepNames) - 1 do
    WriteLogLine('  ' + Uppercase(StepLevels[I]) + ' ' + StepNames[I] + ': ' + StepDetails[I]);
end;

function ServiceState: String;
begin
  Result := '';
  if RunCap('sc.exe', 'query ' + SvcName) <> 0 then Exit;
  if Pos('RUNNING', LastOut) > 0 then Result := 'RUNNING'
  else if Pos('STOPPED', LastOut) > 0 then Result := 'STOPPED'
  else Result := 'PENDING';
end;

function ServiceExists: Boolean;
begin
  Result := ServiceState <> '';
end;

function WaitServiceState(Wanted: String; TimeoutMs: Integer): Boolean;
var
  Waited: Integer;
begin
  Waited := 0;
  Result := ServiceState = Wanted;
  while (not Result) and (Waited < TimeoutMs) do
  begin
    Sleep(500);
    Waited := Waited + 500;
    Result := ServiceState = Wanted;
  end;
end;

// I-2 step 3 (first): stop the service if installed; wait for SERVICE_STOPPED and for the PIDs in run\child.json and
// run\launcher.json whose executable is one of ours (A6a step 2's rule: a reused PID is ignored), 60 s
function StopServiceAndWait: Boolean;
var
  Files: TArrayOfString;
  I, Pid: Integer;
begin
  Result := True;
  if not ServiceExists then Exit;
  if ServiceState <> 'STOPPED' then RunCap('sc.exe', 'stop ' + SvcName);
  Result := WaitServiceState('STOPPED', 60000);
  if not Result then Exit;
  SetArrayLength(Files, 2);
  Files[0] := Home + '\run\child.json';
  Files[1] := Home + '\run\launcher.json';
  for I := 0 to 1 do
  begin
    Pid := JsonInt(ReadFileText(Files[I]), 'pid', 0);
    if Pid > 0 then
      if Ps('$p = Get-Process -Id ' + IntToStr(Pid) + ' -ErrorAction SilentlyContinue; if ($p -and ([string]$p.Path) -like ''*PosHub*'') { if (-not $p.WaitForExit(60000)) { throw ''process ' + IntToStr(Pid) + ' is still running'' } }') <> 0 then
        Result := False;
  end;
end;

// ------------------------------------------------------------------------------------------------ the I-2 steps

function StepPackage: Boolean;
var
  M: String;
begin
  M := ReadFileText(Incoming + '\manifest.json');
  Result := (JsonStr(M, 'version', '') = '{#AppVersion}') and FileExists(Incoming + '\launcher\launcher.mjs') and FileExists(Incoming + '\pos-hub.exe');
  StepDetail := Incoming + ': version ' + JsonStr(M, 'version', '(no manifest)') + ', build ' + IntToStr(JsonInt(M, 'build', 0));
  if JsonTrue(M, 'test') then StepDetail := StepDetail + ', TEST package';
  if not FileExists(Incoming + '\launcher\launcher.mjs') then StepDetail := StepDetail + '; launcher\launcher.mjs missing';
  if not FileExists(Incoming + '\pos-hub.exe') then StepDetail := StepDetail + '; pos-hub.exe missing';
end;

// U3: WinSW-x64.exe 2.12.0 as pinned by winsw.sha256
function StepWinSW: Boolean;
var
  Pin, Got: String;
  P: Integer;
begin
  ExtractTemporaryFile('winsw.sha256');
  Pin := Trim(ReadFileText(ExpandConstant('{tmp}\winsw.sha256')));
  P := Pos(' ', Pin);
  if P > 0 then Pin := Copy(Pin, 1, P - 1);
  Got := '';
  try
    Got := GetSHA256OfFile(ExpandConstant('{app}\pos-hub-service.exe'));
  except
    Got := 'unreadable';
  end;
  Result := (Pin <> '') and (Lowercase(Got) = Lowercase(Pin));
  StepDetail := 'pos-hub-service.exe sha256 ' + Got;
  if not Result then StepDetail := StepDetail + ' <> winsw.sha256 ' + Pin;
end;

function SameFile(A, B: String): Boolean;
begin
  Result := False;
  if not (FileExists(A) and FileExists(B)) then Exit;
  try
    Result := GetSHA256OfFile(A) = GetSHA256OfFile(B);
  except
    Result := False;
  end;
end;

// A6d: every installer installs its own launcher (its own Node copy + launcher.mjs, from the package); the previous
// launcher folder is kept as launcher.prev\ only when it differs from the package's (HA17-10). The launcher has no
// mode that installs itself, so install mode does here what installLauncher() (src/launcher/install.ts) does; in
// upgrade mode `launcher upgrade` step 3 calls installLauncher() itself and this step is not run.
function StepLauncher: Boolean;
var
  Dst, Prev: String;
  Same: Boolean;
begin
  Result := False;
  Dst := ExpandConstant('{app}\launcher');
  Prev := ExpandConstant('{app}\launcher.prev');
  Same := SameFile(Incoming + '\pos-hub.exe', Dst + '\pos-hub-launcher.exe') and SameFile(Incoming + '\launcher\launcher.mjs', Dst + '\launcher.mjs');
  if Same then
  begin
    StepDetail := 'this launcher is already installed (launcher.prev unchanged)';
    Result := True;
    Exit;
  end;
  StepDetail := 'installed from the package';
  if DirExists(Dst) then
  begin
    DelTree(Prev, True, True, True);
    if not RenameFile(Dst, Prev) then
    begin
      StepDetail := 'could not keep the previous launcher as launcher.prev';
      Exit;
    end;
    StepDetail := StepDetail + '; the previous one kept as launcher.prev';
  end;
  ForceDirectories(Dst);
  // Copy-Item (FileCopy was renamed CopyFile in newer Inno Setup; PowerShell works with every version)
  Result := Ps('Copy-Item -LiteralPath ''' + Incoming + '\pos-hub.exe'' -Destination ''' + Dst + '\pos-hub-launcher.exe'' -Force; Copy-Item -LiteralPath ''' + Incoming + '\launcher\launcher.mjs'' -Destination ''' + Dst + '\launcher.mjs'' -Force') = 0;
  if not Result then StepDetail := 'could not copy the launcher into ' + Dst;
end;

// I-2 step 3, U3: service registration + account first (spike S2: the ACL by service SID works only after this)
function StepService: Boolean;
var
  Exe: String;
  R: Integer;
begin
  Result := False;
  Exe := ExpandConstant('{app}\pos-hub-service.exe');
  if ServiceExists then R := RunCap(Exe, 'refresh') else R := RunCap(Exe, 'install');
  if R <> 0 then
  begin
    StepDetail := 'WinSW install / refresh exit ' + IntToStr(R) + ': ' + LastOut;
    Exit;
  end;
  R := RunCap('sc.exe', 'config ' + SvcName + ' obj= "NT SERVICE\' + SvcName + '"');
  if R <> 0 then
  begin
    StepDetail := 'sc config obj= exit ' + IntToStr(R) + ': ' + LastOut;
    Exit;
  end;
  RunCap('sc.exe', 'qc ' + SvcName);
  Result := Pos('NT SERVICE\' + SvcName, LastOut) > 0;
  StepDetail := 'service ' + SvcName + ' runs as NT SERVICE\' + SvcName;
  if not Result then StepDetail := 'sc qc does not show NT SERVICE\' + SvcName + ': ' + LastOut;
end;

function ExtractServiceSid(S: String): String;
var
  P: Integer;
begin
  Result := '';
  P := Pos('S-1-5-80-', S);
  if P = 0 then Exit;
  while ((CharAt(S, P) >= '0') and (CharAt(S, P) <= '9')) or (CharAt(S, P) = '-') or (CharAt(S, P) = 'S') do
  begin
    Result := Result + CharAt(S, P);
    P := P + 1;
  end;
end;

// A8 (HA6-13): ProgramData\PosHub inheritance off; Full SYSTEM, Administrators; Modify the service account by its SID
// (sc showsid, after the service exists); nothing for Users, Authenticated Users, Everyone, CREATOR OWNER
function StepAcl: Boolean;
var
  Sid: String;
  R: Integer;
begin
  Result := False;
  ForceDirectories(Home);
  RunCap('sc.exe', 'showsid ' + SvcName);
  Sid := ExtractServiceSid(LastOut);
  if Sid = '' then
  begin
    StepDetail := 'sc showsid gave no service SID: ' + LastOut;
    Exit;
  end;
  R := RunCap('icacls.exe', '"' + Home + '" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *' + Sid + ':(OI)(CI)M');
  if R <> 0 then
  begin
    StepDetail := 'icacls grant exit ' + IntToStr(R) + ': ' + LastOut;
    Exit;
  end;
  R := RunCap('icacls.exe', '"' + Home + '" /remove:g *S-1-5-32-545 *S-1-5-11 *S-1-1-0 *S-1-3-0');
  Result := R = 0;
  StepDetail := Home + ': SYSTEM, Administrators full; ' + Sid + ' (NT SERVICE\' + SvcName + ') modify; inheritance off';
  if not Result then StepDetail := 'icacls remove exit ' + IntToStr(R) + ': ' + LastOut;
end;

procedure SetHubEnv;
begin
  SetEnvironmentVariable('POS_HUB_HOME', Home);
  SetEnvironmentVariable('POS_HUB_CONFIG', Home + '\config.json');
end;

// A9 / A6f: the seed (this page's values only) goes through `launcher install <package> --seed <json>`; the launcher
// writes config.json through the config writer (A9a) only when it is missing, and never advertised_host
function StepLauncherInstall: Boolean;
var
  Seed, Launcher: String;
  R: Integer;
begin
  SetHubEnv;
  Seed := '{"opening_hours":{"opens":' + IntToStr(Opens) + ',"closes":' + IntToStr(Closes) + '},"maintenance_hour":' + IntToStr(MaintHour) + '}';
  Launcher := ExpandConstant('{app}\launcher');
  StepDetail := Seed;
  StringChangeEx(Seed, '"', '\"', True);
  R := RunCap(Launcher + '\pos-hub-launcher.exe', '"' + Launcher + '\launcher.mjs" install "' + Incoming + '" --seed "' + Seed + '"' + AllowTestArg);
  Result := R = 0;
  StepDetail := 'launcher install exit ' + IntToStr(R) + ', seed ' + StepDetail + ': ' + LastOut;
end;

// I-2 step 3 (HA5-9, HA6-12): WaitToKillServiceTimeout = 30000; the original value saved only the first time
function StepWaitToKill: Boolean;
var
  Orig: String;
begin
  if not RegValueExists(HKLM, OurKey, 'WaitToKillServiceTimeoutOriginal') then
  begin
    if not RegQueryStringValue(HKLM, ControlKey, 'WaitToKillServiceTimeout', Orig) then Orig := '-';
    RegWriteStringValue(HKLM, OurKey, 'WaitToKillServiceTimeoutOriginal', Orig);
  end;
  RegQueryStringValue(HKLM, OurKey, 'WaitToKillServiceTimeoutOriginal', Orig);
  Result := RegWriteStringValue(HKLM, ControlKey, 'WaitToKillServiceTimeout', '30000');
  StepDetail := 'WaitToKillServiceTimeout = 30000 (original ' + Orig + ', restored by the uninstaller); takes effect after a restart';
end;

// A9b / U10: delete the rule named "POS Hub", add it for http_port only, Private + Public, local subnet only
function StepFirewall: Boolean;
var
  R: Integer;
begin
  RunCap('netsh.exe', 'advfirewall firewall delete rule name="POS Hub"');
  R := RunCap('netsh.exe', 'advfirewall firewall add rule name="POS Hub" dir=in action=allow protocol=TCP localport=' + IntToStr(HttpPort) + ' profile=private,public remoteip=localsubnet');
  Result := R = 0;
  StepDetail := 'inbound TCP ' + IntToStr(HttpPort) + ', profiles Private + Public, remote = local subnet';
  if not Result then StepDetail := 'netsh add rule exit ' + IntToStr(R) + ': ' + LastOut;
end;

// I-2 step 4 (best effort)
function StepNetworkPrivate: Boolean;
begin
  Result := False;
  if not PrivateCheck.Checked then
  begin
    StepDetail := 'not changed (not chosen on the "Time and network" page)';
    Exit;
  end;
  Result := Ps('Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq ''Public'' } | Set-NetConnectionProfile -NetworkCategory Private; (Get-NetConnectionProfile | ForEach-Object { [string]$_.Name + '' = '' + [string]$_.NetworkCategory }) -join '', ''') = 0;
  StepDetail := LastOut;
  if Result and (Pos('Public', LastOut) > 0) then Result := False;
end;

function StepPower: Boolean;
var
  Failed: String;
begin
  Failed := '';
  if RunCap('powercfg.exe', '/change standby-timeout-ac 0') <> 0 then Failed := Failed + ' standby-ac';
  if RunCap('powercfg.exe', '/change standby-timeout-dc 0') <> 0 then Failed := Failed + ' standby-dc';
  if RunCap('powercfg.exe', '/hibernate off') <> 0 then Failed := Failed + ' hibernate';
  if RunCap('powercfg.exe', '/setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0') <> 0 then Failed := Failed + ' usb-suspend-ac';
  if RunCap('powercfg.exe', '/setdcvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0') <> 0 then Failed := Failed + ' usb-suspend-dc';
  if RunCap('powercfg.exe', '/change disk-timeout-ac 0') <> 0 then Failed := Failed + ' disk-ac';
  if RunCap('powercfg.exe', '/change disk-timeout-dc 0') <> 0 then Failed := Failed + ' disk-dc';
  if RunCap('powercfg.exe', '/setactive SCHEME_CURRENT') <> 0 then Failed := Failed + ' setactive';
  Result := Failed = '';
  StepDetail := 'standby 0, hibernate off, USB selective suspend off, disk timeout 0';
  if not Result then StepDetail := StepDetail + '; failed:' + Failed;
end;

// U11 / A9c: Windows Update active hours from the opening hours (the open period capped at 18 h, ending at closing)
function StepActiveHours: Boolean;
begin
  Result := RegWriteDWordValue(HKLM, WuPolicyKey, 'SetActiveHours', 1) and
    RegWriteDWordValue(HKLM, WuPolicyKey, 'ActiveHoursStart', ActStart) and
    RegWriteDWordValue(HKLM, WuPolicyKey, 'ActiveHoursEnd', ActEnd);
  StepDetail := 'no update restart between ' + TwoDigits(ActStart) + ':00 and ' + TwoDigits(ActEnd) + ':00';
end;

// HA8-16: every data folder (data*) and backups\
function StepDefender: Boolean;
begin
  Result := Ps('Add-MpPreference -ExclusionPath ''' + Home + '\data*'',''' + Home + '\backups''') = 0;
  StepDetail := Home + '\data*, ' + Home + '\backups';
  if not Result then StepDetail := StepDetail + ': ' + LastOut;
end;

function ChosenTz: String;
begin
  Result := CurrentTz;
  if WizardSilent then Result := ExpandConstant('{param:TZ|' + CurrentTz + '}')
  else if (TzCombo <> nil) and (TzCombo.ItemIndex >= 0) then Result := TzIds[TzCombo.ItemIndex];
end;

function StepTimeZone: Boolean;
var
  Tz: String;
begin
  Tz := ChosenTz;
  if (Tz = '') or (Tz = CurrentTz) then
  begin
    Result := CurrentTz <> '';
    StepDetail := 'kept ' + CurrentTz;
    Exit;
  end;
  Result := RunCap('tzutil.exe', '/s "' + Tz + '"') = 0;
  StepDetail := 'set to ' + Tz;
  if not Result then StepDetail := 'tzutil /s ' + Tz + ': ' + LastOut;
end;

function StepWindowsTime: Boolean;
var
  R: Integer;
begin
  Result := False;
  if RunCap('sc.exe', 'config w32time start= auto') <> 0 then
  begin
    StepDetail := 'sc config w32time: ' + LastOut;
    Exit;
  end;
  RunCap('net.exe', 'start w32time');
  RunCap('sc.exe', 'query w32time');
  if Pos('RUNNING', LastOut) = 0 then
  begin
    StepDetail := 'Windows Time is not running';
    Exit;
  end;
  R := RunCap('w32tm.exe', '/resync /force');
  Result := R = 0;
  StepDetail := 'Windows Time automatic, running; resync exit ' + IntToStr(R) + ': ' + LastOut;
end;

// I-2 step 5
function StepStart: Boolean;
begin
  RunCap('sc.exe', 'start ' + SvcName);
  Result := WaitServiceState('RUNNING', 30000);
  StepDetail := 'service ' + SvcName + ' running; setup page http://localhost:' + IntToStr(HttpPort) + '/setup';
  if not Result then StepDetail := 'the service did not reach RUNNING in 30 s: ' + LastOut;
end;

function DoStep(Id: Integer): Boolean;
begin
  StepDetail := '';
  Result := False;
  try
    case Id of
      1: Result := StepPackage;
      2: Result := StepWinSW;
      3: Result := StepLauncher;
      4: Result := StepService;
      5: Result := StepAcl;
      6: Result := StepLauncherInstall;
      7: Result := StepWaitToKill;
      8: Result := StepFirewall;
      9: Result := StepNetworkPrivate;
      10: Result := StepPower;
      11: Result := StepActiveHours;
      12: Result := StepDefender;
      13: Result := StepTimeZone;
      14: Result := StepWindowsTime;
      15: Result := StepStart;
    end;
  except
    Result := False;
    StepDetail := StepDetail + ' (error: ' + GetExceptionMessage + ')';
  end;
end;

procedure RunMust(Name: String; Id: Integer);
begin
  if MustFailed then
  begin
    AddStep(Name, 'skipped', 'not done: an earlier "must" step failed');
    Exit;
  end;
  if WizardForm <> nil then WizardForm.StatusLabel.Caption := Name + '...';
  if DoStep(Id) then AddStep(Name, 'green', StepDetail)
  else
  begin
    AddStep(Name, 'red', StepDetail);
    MustFailed := True;
  end;
end;

procedure RunBest(Name: String; Id: Integer);
begin
  if MustFailed then
  begin
    AddStep(Name, 'skipped', 'not done: an earlier "must" step failed');
    Exit;
  end;
  if WizardForm <> nil then WizardForm.StatusLabel.Caption := Name + '...';
  if DoStep(Id) then AddStep(Name, 'green', StepDetail) else AddStep(Name, 'amber', StepDetail);
end;

procedure DoFreshInstall;
begin
  OpenLog;
  // I-2 step 3: must succeed (the service was stopped in PrepareToInstall, before any file was copied)
  RunMust('Package', 1);
  RunMust('Service wrapper (WinSW 2.12.0)', 2);
  RunMust('Launcher', 3);
  RunMust('Service and account', 4);
  RunMust('Folder permissions (A8)', 5);
  RunMust('Seed config and hub build (launcher install)', 6);
  RunMust('Shutdown time', 7);
  RunMust('Firewall rule "POS Hub"', 8);
  // I-2 step 4: best effort, logged, shown on the last page
  RunBest('Network profile Private', 9);
  RunBest('Power settings', 10);
  RunBest('Windows Update active hours', 11);
  RunBest('Defender exclusions', 12);
  RunBest('Time zone', 13);
  RunBest('Windows Time', 14);
  // I-2 step 5
  RunMust('Start the hub', 15);
end;

// ------------------------------------------------------------------------- I-3: the question files of `launcher upgrade`

procedure WriteAlive;
begin
  if AskAliveOn and (AskDir <> '') then SaveStringToFile(AskDir + '\alive', IntToStr(GetTickCount), False);
end;

// writes `alive` while a question dialog is open (the dialog's message loop runs the timer)
procedure AliveTimerProc(AWnd, AMsg, AIdEvent, ATick: LongWord);
begin
  WriteAlive;
end;

function NewForm(W, H: Integer): TSetupForm;
begin
#if Ver >= EncodeVer(6, 6, 0)
  Result := CreateCustomForm(W, H, False, False);
#else
  Result := CreateCustomForm;
  Result.ClientWidth := ScaleX(W);
  Result.ClientHeight := ScaleY(H);
#endif
  Result.Caption := 'POS Hub';
end;

procedure BrowseClick(Sender: TObject);
var
  F: String;
begin
  F := BrowseEdit.Text;
  if GetOpenFileName('Choose the file', F, '', 'All files (*.*)|*.*', '') then BrowseEdit.Text := F;
end;

// shows one question (choice / text / secret / file) and returns the person's answer
function AskPerson(Q: String; var Value: String): Boolean;
var
  Form: TSetupForm;
  Lbl: TNewStaticText;
  Edit: TNewEdit;
  Combo: TNewComboBox;
  Browse, OkButton: TNewButton;
  QType, Def: String;
  Values, Texts: TArrayOfString;
  I: Integer;
begin
  QType := JsonStr(Q, 'type', 'text');
  Def := JsonStr(Q, 'default', '');
  Form := NewForm(460, 190);
  Combo := nil;
  Edit := nil;
  try
    Lbl := TNewStaticText.Create(Form);
    Lbl.Parent := Form;
    Lbl.AutoSize := False;
    Lbl.WordWrap := True;
    Lbl.Left := ScaleX(12);
    Lbl.Top := ScaleY(12);
    Lbl.Width := Form.ClientWidth - ScaleX(24);
    Lbl.Height := ScaleY(84);
    Lbl.Caption := JsonStr(Q, 'text', '');
    if QType = 'choice' then
    begin
      JsonChoices(Q, 'choices', Values, Texts);
      Combo := TNewComboBox.Create(Form);
      Combo.Parent := Form;
      Combo.Style := csDropDownList;
      Combo.Left := ScaleX(12);
      Combo.Top := ScaleY(104);
      Combo.Width := Form.ClientWidth - ScaleX(24);
      // the person sees each choice's text; the answer is its value
      for I := 0 to GetArrayLength(Values) - 1 do
      begin
        Combo.Items.Add(Texts[I]);
        if Values[I] = Def then Combo.ItemIndex := I;
      end;
      if (Combo.ItemIndex < 0) and (Combo.Items.Count > 0) then Combo.ItemIndex := 0;
    end
    else
    begin
      Edit := TNewEdit.Create(Form);
      Edit.Parent := Form;
      Edit.Left := ScaleX(12);
      Edit.Top := ScaleY(104);
      Edit.Width := Form.ClientWidth - ScaleX(24);
      if QType = 'secret' then Edit.PasswordChar := '*' else Edit.Text := Def;
      if QType = 'file' then
      begin
        Edit.Width := Form.ClientWidth - ScaleX(120);
        BrowseEdit := Edit;
        Browse := TNewButton.Create(Form);
        Browse.Parent := Form;
        Browse.Caption := 'Browse...';
        Browse.Left := Form.ClientWidth - ScaleX(100);
        Browse.Top := ScaleY(102);
        Browse.Width := ScaleX(88);
        Browse.OnClick := @BrowseClick;
      end;
    end;
    OkButton := TNewButton.Create(Form);
    OkButton.Parent := Form;
    OkButton.Caption := 'OK';
    OkButton.ModalResult := mrOk;
    OkButton.Default := True;
    OkButton.Width := ScaleX(88);
    OkButton.Left := Form.ClientWidth - ScaleX(100);
    OkButton.Top := Form.ClientHeight - ScaleY(36);
    // a closed window asks again: the launcher waits for an answer while `alive` is fresh
    repeat until Form.ShowModal = mrOk;
    if Combo <> nil then
    begin
      if (Combo.ItemIndex >= 0) and (Combo.ItemIndex < GetArrayLength(Values)) then Value := Values[Combo.ItemIndex] else Value := '';
    end
    else Value := Edit.Text;
    Result := True;
  finally
    Form.Free;
  end;
end;

function GetAnswer(Q: String; var Value: String): Boolean;
begin
  if WizardSilent then
  begin
    Result := True;
    if AnswerIdx < GetArrayLength(Answers) then
    begin
      Value := Answers[AnswerIdx];
      AnswerIdx := AnswerIdx + 1;
    end
    else if JsonHas(Q, 'default') then
      Value := JsonStr(Q, 'default', '')
    else
      Result := False;
  end
  else
    Result := AskPerson(Q, Value);
end;

procedure WriteAnswer(N: Integer; Id, Value: String);
var
  F: String;
begin
  F := AskDir + '\answer-' + IntToStr(N) + '.json';
  SaveStringToFile(F + '.tmp', '{"id":"' + JsonEscape(Id) + '","value":"' + JsonEscape(Value) + '"}', False);
  if not RenameFile(F + '.tmp', F) then Log('answer ' + IntToStr(N) + ': rename failed');
end;

// BR-31: the last non-empty line of the upgrade log (the launcher's words, e.g. "OPERATOR_BUSY: ...")
function LastLogLine(Path: String): String;
var
  Lines: TArrayOfString;
  I: Integer;
begin
  Result := '(no log: ' + Path + ')';
  if not LoadStringsFromFile(Path, Lines) then Exit;
  for I := GetArrayLength(Lines) - 1 downto 0 do
    if Trim(Lines[I]) <> '' then
    begin
      Result := Trim(Lines[I]);
      Exit;
    end;
end;

procedure DoUpgrade;
var
  R, N: Integer;
  T, StartedAt, LastAliveAt, LaChangedAt: DWord;
  Timer: LongWord;
  La, Q, Value, AnswersFile, UpLog, ExitFile, LauncherExit: String;
  AskExt: Boolean;
  S: AnsiString;
begin
  OpenLog;
  RunMust('Package', 1);
  // BR-27 (A8): the permissions again (a PosHub folder copied in, RB-7 §2); repeatable
  RunMust('Folder permissions (A8)', 5);
  if MustFailed then Exit;
#ifdef AllowTest
  AnswersFile := ExpandConstant('{param:ANSWERS|}');
  if AnswersFile <> '' then LoadStringsFromFile(AnswersFile, Answers);
  AskExt := WizardSilent and (ExpandConstant('{param:ASKEXTERNAL|0}') = '1');
#else
  // BR-31: /ANSWERS and /ASKEXTERNAL exist only in a /DAllowTest=1 build
  AnswersFile := '';
  AskExt := False;
#endif
  AnswerIdx := 0;
  // I-3 (HA17-2): run\ask-<id>\, Administrators only
  AskDir := Home + '\run\ask-' + GetDateTimeString('yyyymmddhhnnss', #0, #0);
  ForceDirectories(AskDir);
  if RunCap('icacls.exe', '"' + AskDir + '" /inheritance:r /grant:r *S-1-5-32-544:(OI)(CI)F') <> 0 then
  begin
    AddStep('Question folder', 'red', 'icacls ' + AskDir + ': ' + LastOut);
    MustFailed := True;
    Exit;
  end;
  AddStep('Question folder', 'green', AskDir + ' (Administrators only)');
  SetHubEnv;
  AskAliveOn := True;
  WriteAlive;
  // A6d: `launcher upgrade` runs from the package folder (its Node, its launcher\launcher.mjs), never from the
  // launcher folder it replaces; not waited for; its stdout (JSON log lines) and stderr go to logs\upgrade-<id>.log
  UpLog := Home + '\logs\upgrade-' + GetDateTimeString('yyyymmddhhnnss', #0, #0) + '.log';
  AddStep('Upgrade log', 'green', UpLog);
  // BR-31: the wrapper writes launcher-exit (the exit code) when the launcher process ends, whatever the reason
  ExitFile := AskDir + '\launcher-exit';
  if not Exec(ExpandConstant('{cmd}'), '/V:ON /S /C "("' + Incoming + '\pos-hub.exe" "' + Incoming + '\launcher\launcher.mjs" upgrade "' + Incoming + '" --ask-dir "' + AskDir + '"' + AllowTestArg + ' > "' + UpLog + '" 2>&1) & echo !errorlevel!>"' + ExitFile + '""',
    Incoming, SW_HIDE, ewNoWait, R) then
  begin
    AddStep('Upgrade (launcher upgrade)', 'red', 'could not start the launcher from ' + Incoming + ': ' + SysErrorMessage(R));
    MustFailed := True;
    Exit;
  end;
  Timer := SetTimer(0, 0, 5000, CreateCallback(@AliveTimerProc));
  StartedAt := GetTickCount;
  LastAliveAt := StartedAt;
  LaChangedAt := StartedAt;
  La := '';
  N := 1;
  UpgradeResult := '';
  LauncherExit := '';
  while True do
  begin
    T := GetTickCount;
    if T - LastAliveAt >= 5000 then
    begin
      WriteAlive;
      LastAliveAt := T;
    end;
    if LoadStringFromFile(AskDir + '\result.json', S) and (Pos('}', String(S)) > 0) then
    begin
      UpgradeResult := String(S);
      Break;
    end;
    // BR-31: the launcher process ended; result.json is read once more (written before its exit)
    if LoadStringFromFile(ExitFile, S) and (Trim(String(S)) <> '') then
    begin
      LauncherExit := Trim(String(S));
      if LoadStringFromFile(AskDir + '\result.json', S) and (Pos('}', String(S)) > 0) then UpgradeResult := String(S);
      Break;
    end;
    if LoadStringFromFile(AskDir + '\launcher-alive', S) and (String(S) <> La) then
    begin
      La := String(S);
      LaChangedAt := T;
    end;
    // HA18-6: 60 s without a change of launcher-alive -> "run the installer again"
    if T - LaChangedAt > 60000 then Break;
    if LoadStringFromFile(AskDir + '\question-' + IntToStr(N) + '.json', S) and (Pos('}', String(S)) > 0) then
    begin
      Q := String(S);
      Log('question ' + IntToStr(N) + ' (' + JsonStr(Q, 'type', '?') + ', id ' + JsonStr(Q, 'id', '?') + ')');
      if AskExt then
        Log('question ' + IntToStr(N) + ': answered by another process (/ASKEXTERNAL=1)')
      else if GetAnswer(Q, Value) then
        WriteAnswer(N, JsonStr(Q, 'id', ''), Value)
      else
      begin
        // no answer: stop `alive`; the launcher takes its default or stops before its next change (HA18-1)
        AskAliveOn := False;
        Log('question ' + IntToStr(N) + ': no answer given in silent mode');
      end;
      Value := '';
      N := N + 1;
      LaChangedAt := GetTickCount;
      LastAliveAt := 0;
    end;
    if WizardForm <> nil then
      WizardForm.StatusLabel.Caption := 'Upgrading the hub (questions answered: ' + IntToStr(N - 1) + ')...';
    Sleep(250);
  end;
  KillTimer(0, Timer);
  AskAliveOn := False;
  UpgradeDone := UpgradeResult <> '';
  UpgradeOk := UpgradeDone and JsonTrue(UpgradeResult, 'ok');
  if (not UpgradeDone) and (LauncherExit <> '') then
    AddStep('Upgrade (launcher upgrade)', 'red', 'the launcher ended (exit ' + LauncherExit + '): ' + LastLogLine(UpLog))
  else if not UpgradeDone then
    AddStep('Upgrade (launcher upgrade)', 'red', 'the launcher stopped answering for 60 s: run the installer again')
  else if UpgradeOk then
    AddStep('Upgrade (launcher upgrade)', 'green', JsonStr(UpgradeResult, 'outcome', '?') + ': ' + JsonStr(UpgradeResult, 'text', '') + ' / result.json ' + UpgradeResult)
  else
    AddStep('Upgrade (launcher upgrade)', 'red', JsonStr(UpgradeResult, 'outcome', '?') + ': ' + JsonStr(UpgradeResult, 'text', '') + ' / result.json ' + UpgradeResult);
  if not UpgradeOk then MustFailed := True;
  if UpgradeDone then DelTree(AskDir, True, True, True);
end;

// ------------------------------------------------------------------------------------------------- wizard and events

function NeedsAddPath: Boolean;
var
  P: String;
begin
  if not RegQueryStringValue(HKLM, EnvKey, 'Path', P) then
  begin
    Result := True;
    Exit;
  end;
  Result := Pos(';' + Uppercase(ExpandConstant('{app}')) + ';', ';' + Uppercase(P) + ';') = 0;
end;

procedure UpdateHours;
var
  T: String;
begin
  if not OhRound(OpensEdit.Text, ClosesEdit.Text, Opens, Closes) then
  begin
    HoursInfo.Caption := 'Type the times as HH:MM, for example 12:00 and 03:00.';
    Exit;
  end;
  OhActiveHours(Opens, Closes, ActStart, ActEnd);
  OhMaintenance(Opens, Closes, MaintHour, WhileOpen);
  if Opens = Closes then T := 'Open 24 hours.'
  else
  begin
    T := 'Open ' + TwoDigits(Opens) + ':00 to ' + TwoDigits(Closes) + ':00';
    if Closes < Opens then T := T + ' (next day)';
    T := T + ', in whole hours.';
  end;
  T := T + #13#10 + 'Windows will not restart for updates between ' + TwoDigits(ActStart) + ':00 and ' + TwoDigits(ActEnd) + ':00.' + #13#10 +
    'Nightly maintenance and backup hour: ' + TwoDigits(MaintHour) + ':00.';
  if WhileOpen then T := T + #13#10 + 'The restaurant has no closed hour: the backup will run while it may be open.';
  if KeptHours then T := T + #13#10 + 'Kept from the configuration already on this PC.';
  HoursInfo.Caption := T;
end;

procedure HoursChanged(Sender: TObject);
begin
  UpdateHours;
end;

function NewLabel(Page: TWizardPage; Top: Integer; Caption: String): TNewStaticText;
begin
  Result := TNewStaticText.Create(Page);
  Result.Parent := Page.Surface;
  Result.Top := ScaleY(Top);
  Result.Caption := Caption;
end;

procedure LoadTimeZones;
var
  I: Integer;
  Lines: TArrayOfString;
  F: String;
begin
  SetArrayLength(TzIds, 0);
  F := AddBackslash(GetTempDir) + 'poshub-tz.txt';
  if Ps('[IO.File]::WriteAllLines(''' + F + ''', [string[]]@([TimeZoneInfo]::GetSystemTimeZones() | ForEach-Object { $_.Id })); [TimeZoneInfo]::Local.Id') = 0 then
    CurrentTz := Trim(LastOut);
  if LoadStringsFromFile(F, Lines) then
  begin
    SetArrayLength(TzIds, GetArrayLength(Lines));
    for I := 0 to GetArrayLength(Lines) - 1 do TzIds[I] := Trim(Lines[I]);
  end;
  DeleteFile(F);
end;

function InitializeSetup: Boolean;
var
  V: TWindowsVersion;
  Free, Total, Ram: Int64;
  Media: String;
begin
  Result := True;
  Home := ExpandConstant('{commonappdata}\PosHub');
  Incoming := Home + '\incoming\{#AppVersion}';
  Fresh := not (ServiceExists and FileExists(Home + '\app\current.json'));
  Opens := 12;
  Closes := 0;
  if not Fresh then
  begin
    AddStep('Mode', 'green', 'repair / upgrade: an installed hub was found; `launcher upgrade` does the work');
    Exit;
  end;
  AddStep('Mode', 'green', 'install');
  // I-2 step 1: Windows 10/11 x64 (10 -> warning; MinVersion and ArchitecturesAllowed refuse the rest)
  GetWindowsVersionEx(V);
  if V.Build < 22000 then
  begin
    AddStep('Windows version', 'amber', 'Windows 10 (build ' + IntToStr(V.Build) + '): the hub is meant for Windows 11');
    if SuppressibleMsgBox('This PC runs Windows 10. The POS hub is meant for Windows 11. Install anyway?', mbConfirmation, MB_YESNO, IDYES) <> IDYES then
    begin
      Result := False;
      Exit;
    end;
  end
  else
    AddStep('Windows version', 'green', 'build ' + IntToStr(V.Build));
  // RAM >= 4 GB installed (a 4 GB PC reports a little less: at least 3.5 GiB usable)
  Ram := 0;
  if Ps('[string](Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory') = 0 then Ram := StrToInt64Def(LastOut, 0);
  if Ram < 3758096384 then
  begin
    AddStep('Memory', 'red', IntToStr(Ram div 1048576) + ' MB');
    SuppressibleMsgBox('This PC has less than 4 GB of memory (' + IntToStr(Ram div 1048576) + ' MB). The POS hub needs at least 4 GB.', mbCriticalError, MB_OK, IDOK);
    Result := False;
    Exit;
  end;
  AddStep('Memory', 'green', IntToStr(Ram div 1048576) + ' MB');
  // >= 20 GB free on the ProgramData drive
  if (not GetSpaceOnDisk64(ExpandConstant('{commonappdata}'), Free, Total)) or (Free < 20000000000) then
  begin
    AddStep('Free disk space', 'red', IntToStr(Free div 1000000000) + ' GB free');
    SuppressibleMsgBox('The POS hub needs at least 20 GB of free disk space (' + IntToStr(Free div 1000000000) + ' GB free).', mbCriticalError, MB_OK, IDOK);
    Result := False;
    Exit;
  end;
  AddStep('Free disk space', 'green', IntToStr(Free div 1000000000) + ' GB free');
  // SSD (warning)
  Ps('$n = (Get-Partition -DriveLetter $env:SystemDrive.Substring(0,1)).DiskNumber; [string](Get-PhysicalDisk | Where-Object { [string]$_.DeviceId -eq [string]$n }).MediaType');
  Media := LastOut;
  if Media = 'SSD' then AddStep('Disk type', 'green', 'SSD')
  else
  begin
    AddStep('Disk type', 'amber', 'system disk media type: ' + Media + ' (an SSD is expected)');
    if Media = 'HDD' then
      if SuppressibleMsgBox('The system disk is a hard disk, not an SSD. The hub will be slower and less robust. Install anyway?', mbConfirmation, MB_YESNO, IDYES) <> IDYES then
      begin
        Result := False;
        Exit;
      end;
  end;
  if WizardSilent then
  begin
    Ps('[TimeZoneInfo]::Local.Id');
    CurrentTz := Trim(LastOut);
  end;
end;

procedure InitializeWizard;
var
  I: Integer;
  Cfg: String;
begin
  // A9: an existing config is never rewritten by an installer, so a config kept from an earlier install keeps its
  // opening hours; the page shows them (read only) and active hours follow them ("Change settings" changes them, A9c)
  Cfg := ConfigText;
  KeptHours := JsonHas(Cfg, 'opens') and JsonHas(Cfg, 'closes');
  if KeptHours then
  begin
    Opens := JsonInt(Cfg, 'opens', 12);
    Closes := JsonInt(Cfg, 'closes', 0);
  end;
  HoursPage := CreateCustomPage(wpWelcome, 'Opening hours', 'When is the restaurant open? Times are rounded outwards to whole hours.');
  NewLabel(HoursPage, 0, 'Opens at (HH:MM):');
  OpensEdit := TNewEdit.Create(HoursPage);
  OpensEdit.Parent := HoursPage.Surface;
  OpensEdit.Top := ScaleY(18);
  OpensEdit.Width := ScaleX(80);
  if KeptHours then OpensEdit.Text := TwoDigits(Opens) + ':00'
  else OpensEdit.Text := ExpandConstant('{param:OPENS|' + TwoDigits(Opens) + ':00}');
  OpensEdit.Enabled := not KeptHours;
  NewLabel(HoursPage, 50, 'Closes at (HH:MM; a time before the opening time = after midnight):');
  ClosesEdit := TNewEdit.Create(HoursPage);
  ClosesEdit.Parent := HoursPage.Surface;
  ClosesEdit.Top := ScaleY(68);
  ClosesEdit.Width := ScaleX(80);
  if KeptHours then ClosesEdit.Text := TwoDigits(Closes) + ':00'
  else ClosesEdit.Text := ExpandConstant('{param:CLOSES|' + TwoDigits(Closes) + ':00}');
  ClosesEdit.Enabled := not KeptHours;
  HoursInfo := NewLabel(HoursPage, 104, '');
  HoursInfo.AutoSize := False;
  HoursInfo.WordWrap := True;
  HoursInfo.Width := HoursPage.SurfaceWidth;
  HoursInfo.Height := ScaleY(100);
  OpensEdit.OnChange := @HoursChanged;
  ClosesEdit.OnChange := @HoursChanged;
  UpdateHours;

  TimePage := CreateCustomPage(HoursPage.ID, 'Time and network', 'The hub keeps the restaurant''s time; the tablets reach it over this network.');
  NewLabel(TimePage, 0, 'Time zone:');
  TzCombo := TNewComboBox.Create(TimePage);
  TzCombo.Parent := TimePage.Surface;
  TzCombo.Style := csDropDownList;
  TzCombo.Top := ScaleY(18);
  TzCombo.Width := TimePage.SurfaceWidth;
  if Fresh and not WizardSilent then
  begin
    LoadTimeZones;
    for I := 0 to GetArrayLength(TzIds) - 1 do
    begin
      TzCombo.Items.Add(TzIds[I]);
      if TzIds[I] = CurrentTz then TzCombo.ItemIndex := I;
    end;
  end;
  PrivateCheck := TNewCheckBox.Create(TimePage);
  PrivateCheck.Parent := TimePage.Surface;
  PrivateCheck.Top := ScaleY(60);
  PrivateCheck.Width := TimePage.SurfaceWidth;
  PrivateCheck.Caption := 'Set this PC''s network to Private (recommended on the restaurant network)';
  PrivateCheck.Checked := ExpandConstant('{param:PRIVATE|1}') = '1';

  ResultPage := CreateCustomPage(wpInstalling, 'Result', 'What was done on this PC. Every "must" step has to be green.');
  ResultViewer := TRichEditViewer.Create(ResultPage);
  ResultViewer.Parent := ResultPage.Surface;
  ResultViewer.Width := ResultPage.SurfaceWidth;
  ResultViewer.Height := ResultPage.SurfaceHeight;
  ResultViewer.ReadOnly := True;
  ResultViewer.ScrollBars := ssVertical;
  ResultViewer.UseRichEdit := True;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (not Fresh) and ((PageID = HoursPage.ID) or (PageID = TimePage.ID));
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = HoursPage.ID then
  begin
    Result := OhRound(OpensEdit.Text, ClosesEdit.Text, Opens, Closes);
    if Result then UpdateHours
    else SuppressibleMsgBox('Type the opening and closing times as HH:MM, for example 12:00 and 03:00.', mbError, MB_OK, IDOK);
  end;
end;

function RtfText(S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '\', '\\', True);
  StringChangeEx(Result, '{', '\{', True);
  StringChangeEx(Result, '}', '\}', True);
end;

procedure CurPageChanged(CurPageID: Integer);
var
  I: Integer;
  R, Mark: String;
begin
  if CurPageID <> ResultPage.ID then Exit;
  R := '{\rtf1\ansi\deff0{\fonttbl{\f0 Segoe UI;}}{\colortbl;\red0\green128\blue0;\red200\green0\blue0;\red190\green110\blue0;\red120\green120\blue120;}\fs18 ';
  if MustFailed then R := R + '\cf2\b The installation is NOT complete. Fix the red step, then run this installer again.\b0\cf0\par\par '
  else if Fresh then R := R + '\cf1\b Every "must" step is green. Restart the PC once (the shutdown time takes effect only after a restart).\b0\cf0\par\par '
  else R := R + '\cf1\b The upgrade finished.\b0\cf0\par\par ';
  for I := 0 to GetArrayLength(StepNames) - 1 do
  begin
    if StepLevels[I] = 'green' then Mark := '\cf1 OK '
    else if StepLevels[I] = 'red' then Mark := '\cf2 FAILED '
    else if StepLevels[I] = 'amber' then Mark := '\cf3 CHECK '
    else Mark := '\cf4 NOT DONE ';
    R := R + Mark + '\b ' + RtfText(StepNames[I]) + '\b0\cf0 : ' + RtfText(StepDetails[I]) + '\par ';
  end;
  R := R + '\par Log: ' + RtfText(Home + '\logs\install.log') + '}';
  ResultViewer.RTFText := R;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  // I-2 step 3 (first): in install mode the service is stopped before any file is copied (upgrade: the launcher does)
  if Fresh and not StopServiceAndWait then
    Result := 'The POS Hub service did not stop within 60 s. Nothing was changed. Try again after closing time.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    if Fresh then DoFreshInstall else DoUpgrade;
  end;
end;

function OpenSetupPage: Boolean;
begin
  Result := Fresh and not MustFailed;
end;

function NeedRestart: Boolean;
begin
  // I-2 step 5 (HA6-12): WaitToKillServiceTimeout takes effect only after a restart
  Result := Fresh and not MustFailed;
end;

function GetCustomSetupExitCode: Integer;
begin
  if MustFailed then Result := 10 else Result := 0;
end;

// --------------------------------------------------------------------------------------------------------- uninstall

function AskDeleteData: Boolean;
var
  Form: TSetupForm;
  Lbl: TNewStaticText;
  Check: TNewCheckBox;
  OkButton: TNewButton;
begin
  Result := False;
  try
    Form := NewForm(460, 170);
  except
    // no custom form in this uninstaller: ask with message boxes (default: keep the data)
    if MsgBox('Delete restaurant data (sales, backups, settings in ' + ExpandConstant('{commonappdata}\PosHub') + ')? Default: No, keep it.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      Result := MsgBox('Delete ALL restaurant data on this PC? This cannot be undone.', mbCriticalError, MB_YESNO or MB_DEFBUTTON2) = IDYES;
    Exit;
  end;
  try
    Lbl := TNewStaticText.Create(Form);
    Lbl.Parent := Form;
    Lbl.AutoSize := False;
    Lbl.WordWrap := True;
    Lbl.Left := ScaleX(12);
    Lbl.Top := ScaleY(12);
    Lbl.Width := Form.ClientWidth - ScaleX(24);
    Lbl.Height := ScaleY(60);
    Lbl.Caption := 'The program is removed. The restaurant data (sales, backups, settings in ' + ExpandConstant('{commonappdata}\PosHub') + ') is kept, so a new install continues with it.';
    Check := TNewCheckBox.Create(Form);
    Check.Parent := Form;
    Check.Left := ScaleX(12);
    Check.Top := ScaleY(80);
    Check.Width := Form.ClientWidth - ScaleX(24);
    Check.Caption := 'Delete restaurant data';
    Check.Checked := False;
    OkButton := TNewButton.Create(Form);
    OkButton.Parent := Form;
    OkButton.Caption := 'OK';
    OkButton.ModalResult := mrOk;
    OkButton.Default := True;
    OkButton.Width := ScaleX(88);
    OkButton.Left := Form.ClientWidth - ScaleX(100);
    OkButton.Top := Form.ClientHeight - ScaleY(36);
    Form.ShowModal;
    if Check.Checked then
      Result := MsgBox('Delete ALL restaurant data on this PC (sales, backups, settings)? This cannot be undone. Take out the POSBACKUP stick first if you need its backups.',
        mbCriticalError, MB_YESNO or MB_DEFBUTTON2) = IDYES;
  finally
    Form.Free;
  end;
end;

procedure RemoveFromPath;
var
  P, App: String;
begin
  if not RegQueryStringValue(HKLM, EnvKey, 'Path', P) then Exit;
  App := ExpandConstant('{app}');
  P := ';' + P + ';';
  StringChangeEx(P, ';' + App + ';', ';', True);
  P := Copy(P, 2, Length(P) - 2);
  RegWriteExpandStringValue(HKLM, EnvKey, 'Path', P);
end;

// uninstall (§6.4): stop + delete the service, delete the "POS Hub" firewall rules, restore WaitToKillServiceTimeout,
// remove Program Files; ProgramData kept unless "Delete restaurant data" is ticked (default off) and confirmed
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Orig: String;
begin
  Home := ExpandConstant('{commonappdata}\PosHub');
  if CurUninstallStep = usUninstall then
  begin
    DeleteData := False;
    if not UninstallSilent then DeleteData := AskDeleteData;
    if ServiceExists then
    begin
      if ServiceState <> 'STOPPED' then RunCap('sc.exe', 'stop ' + SvcName);
      WaitServiceState('STOPPED', 60000);
      if RunCap(ExpandConstant('{app}\pos-hub-service.exe'), 'uninstall') <> 0 then RunCap('sc.exe', 'delete ' + SvcName);
    end;
    RunCap('netsh.exe', 'advfirewall firewall delete rule name="POS Hub"');
    RunCap('netsh.exe', 'advfirewall firewall delete rule name="POS Hub guest"');
    if RegQueryStringValue(HKLM, OurKey, 'WaitToKillServiceTimeoutOriginal', Orig) then
    begin
      if Orig = '-' then RegDeleteValue(HKLM, ControlKey, 'WaitToKillServiceTimeout')
      else RegWriteStringValue(HKLM, ControlKey, 'WaitToKillServiceTimeout', Orig);
    end;
    RegDeleteKeyIncludingSubkeys(HKLM, OurKey);
    RemoveFromPath;
  end;
  if (CurUninstallStep = usPostUninstall) and DeleteData then
    DelTree(Home, True, True, True);
end;
