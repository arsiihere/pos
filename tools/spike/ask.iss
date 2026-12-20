; 10 §11 spike S2, I-3 (HA17-2): Inno Setup drives a child through question / answer files. The child (asker.mjs, a
; stand-in for `launcher upgrade --ask-dir`) is started without waiting; Setup polls the folder for question-<n>.json,
; writes answer-<n>.json (temp + rename), and waits for result.json. Run silently:
;   spike-ask.exe /VERYSILENT /SUPPRESSMSGBOXES /LOG=<file> /ASKDIR=<dir> /NODE=<node.exe> /ASKER=<asker.mjs>
[Setup]
AppName=PosHubSpikeAsk
AppVersion=0.0.1
CreateAppDir=no
Uninstallable=no
PrivilegesRequired=admin
OutputBaseFilename=spike-ask
DisableWelcomePage=yes
DisableReadyPage=yes
DisableFinishedPage=yes

[Code]
procedure Trace(Dir, Msg: String);
begin
  Log(Msg);
  SaveStringToFile(AddBackslash(Dir) + 'inno-trace.txt', Msg + #13#10, True);
end;

function ExtractId(S: String): String;
var
  P: Integer;
  Rest: String;
begin
  Result := '';
  P := Pos('"id":"', S);
  if P = 0 then exit;
  Rest := Copy(S, P + 6, Length(S));
  Result := Copy(Rest, 1, Pos('"', Rest) - 1);
end;

procedure RunAsk;
var
  AskDir, Node, Asker, QFile, AFile, Answer, Value: String;
  S: AnsiString;
  N, ResultCode, Waited: Integer;
begin
  AskDir := ExpandConstant('{param:ASKDIR}');
  Node := ExpandConstant('{param:NODE}');
  Asker := ExpandConstant('{param:ASKER}');
  Trace(AskDir, 'start ' + Node + ' ' + Asker);
  if not Exec(Node, '"' + Asker + '" "' + AskDir + '"', AskDir, SW_HIDE, ewNoWait, ResultCode) then
  begin
    Trace(AskDir, 'exec failed ' + IntToStr(ResultCode));
    exit;
  end;
  Trace(AskDir, 'child started (ewNoWait)');
  N := 1;
  Waited := 0;
  while Waited < 90000 do
  begin
    if FileExists(AddBackslash(AskDir) + 'result.json') then
    begin
      if LoadStringFromFile(AddBackslash(AskDir) + 'result.json', S) then
      begin
        Trace(AskDir, 'result ' + String(S));
        SaveStringToFile(AddBackslash(AskDir) + 'inno-done.txt', S, False);
        exit;
      end;
    end;
    QFile := AddBackslash(AskDir) + 'question-' + IntToStr(N) + '.json';
    if FileExists(QFile) then
    begin
      if LoadStringFromFile(QFile, S) then
      begin
        if Pos('"type":"choice"', String(S)) > 0 then Value := 'yes' else Value := 'OLD HUB IS OFF';
        Answer := '{"n":' + IntToStr(N) + ',"id":"' + ExtractId(String(S)) + '","value":"' + Value + '"}';
        AFile := AddBackslash(AskDir) + 'answer-' + IntToStr(N) + '.json';
        SaveStringToFile(AFile + '.tmp', Answer, False);
        if not RenameFile(AFile + '.tmp', AFile) then Trace(AskDir, 'rename failed ' + AFile);
        SaveStringToFile(AddBackslash(AskDir) + 'alive', GetDateTimeString('hh:nn:ss', #0, #0), False);
        Trace(AskDir, 'answered ' + IntToStr(N) + ' after ' + IntToStr(Waited) + ' ms: ' + Answer);
        N := N + 1;
      end;
    end;
    Sleep(100);
    Waited := Waited + 100;
  end;
  Trace(AskDir, 'timeout');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then RunAsk;
end;
