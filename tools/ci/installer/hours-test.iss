; 10 A9c / T24 on the Windows installer job: runs the installer's own Pascal (apps/hub/deploy/windows/opening-hours.iss)
; over the shared case table apps/hub/test/lifecycle/opening-hours-cases.txt and writes one line per case:
;   PASS <case>   or   FAIL <case> got <opens> <closes> | <start> <end> | <hour> <while_open>
; Run:  hours-test.exe /VERYSILENT /SUPPRESSMSGBOXES /CASES=<cases.txt> /OUT=<result.txt>   (exits at once, no install)
[Setup]
AppName=PosHubHoursTest
AppVersion=0.0.1
CreateAppDir=no
Uninstallable=no
PrivilegesRequired=lowest
OutputBaseFilename=hours-test
DisableWelcomePage=yes

[Code]
#include "..\..\..\apps\hub\deploy\windows\opening-hours.iss"

function NextToken(var S: String): String;
var
  P: Integer;
begin
  S := Trim(S);
  P := Pos(' ', S);
  if P = 0 then
  begin
    Result := S;
    S := '';
  end
  else
  begin
    Result := Copy(S, 1, P - 1);
    S := Copy(S, P + 1, Length(S));
  end;
end;

function NextPart(var S: String): String;
var
  P: Integer;
begin
  P := Pos('|', S);
  if P = 0 then
  begin
    Result := Trim(S);
    S := '';
  end
  else
  begin
    Result := Trim(Copy(S, 1, P - 1));
    S := Copy(S, P + 1, Length(S));
  end;
end;

function B(V: Boolean): String;
begin
  if V then Result := '1' else Result := '0';
end;

function InitializeSetup: Boolean;
var
  Lines: TArrayOfString;
  I, Opens, Closes, StartH, EndH, Hour: Integer;
  WhileOpen, Ok: Boolean;
  Line, Rest, InPart, Expect, OpensAt, ClosesAt, Got, OutFile: String;
begin
  Result := False;
  OutFile := ExpandConstant('{param:OUT}');
  SaveStringToFile(OutFile, '', False);
  if not LoadStringsFromFile(ExpandConstant('{param:CASES}'), Lines) then
  begin
    SaveStringToFile(OutFile, 'FAIL cannot read the case table' + #13#10, True);
    Exit;
  end;
  for I := 0 to GetArrayLength(Lines) - 1 do
  begin
    Line := Trim(Lines[I]);
    if (Line = '') or (Copy(Line, 1, 1) = '#') then Continue;
    Rest := Line;
    InPart := NextPart(Rest);
    Expect := Trim(Rest);
    OpensAt := NextToken(InPart);
    ClosesAt := NextToken(InPart);
    Ok := OhRound(OpensAt, ClosesAt, Opens, Closes);
    if Ok then
    begin
      OhActiveHours(Opens, Closes, StartH, EndH);
      OhMaintenance(Opens, Closes, Hour, WhileOpen);
      Got := IntToStr(Opens) + ' ' + IntToStr(Closes) + ' | ' + IntToStr(StartH) + ' ' + IntToStr(EndH) + ' | ' +
        IntToStr(Hour) + ' ' + B(WhileOpen);
    end
    else
      Got := 'invalid';
    // the expected text, spaces normalised like Got
    Rest := Expect;
    Expect := '';
    while Rest <> '' do
    begin
      InPart := NextPart(Rest);
      if Expect <> '' then Expect := Expect + ' | ';
      while InPart <> '' do
      begin
        if (Expect <> '') and (Copy(Expect, Length(Expect), 1) <> ' ') then Expect := Expect + ' ';
        Expect := Expect + NextToken(InPart);
      end;
    end;
    if Got = Expect then
      SaveStringToFile(OutFile, 'PASS ' + Line + #13#10, True)
    else
      SaveStringToFile(OutFile, 'FAIL ' + Line + ' got ' + Got + #13#10, True);
  end;
  SaveStringToFile(OutFile, 'DONE' + #13#10, True);
end;
