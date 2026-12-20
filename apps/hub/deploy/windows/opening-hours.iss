// 10 §3.3 A9c (U11, HA5-17, HA6-16; v0.20 owner 2026-12-18): the opening-hours arithmetic of the installer page, in
// Pascal because Setup runs before any hub or launcher code exists on the PC. It mirrors
// apps/hub/src/lifecycle/opening-hours.ts line for line; both are checked against the same case table,
// apps/hub/test/lifecycle/opening-hours-cases.txt (vitest in the gate, tools/ci/installer/hours-test.iss on the Windows
// installer job), so the two cannot drift apart. Included by PosHubSetup.iss and hours-test.iss ([Code] section).
//
// opening_hours = { opens, closes } in whole hours 0-23; closes < opens = closes after midnight; opens = closes = 24 h.
// Active hours = the open period capped at 18 h ending at closing. maintenance_hour = 4 if 04:00-05:00 is closed, else
// the first full closed hour after closing; open 24 h -> 4, and the backup may run while the restaurant is open.

function OhMod24(H: Integer): Integer;
begin
  Result := ((H mod 24) + 24) mod 24;
end;

function OhMod1440(M: Integer): Integer;
begin
  Result := ((M mod 1440) + 1440) mod 1440;
end;

function OhIsDigits(S: String): Boolean;
var
  I: Integer;
begin
  Result := Length(S) > 0;
  for I := 1 to Length(S) do
    if (S[I] < '0') or (S[I] > '9') then Result := False;
end;

// "H:MM" / "HH:MM", 0:00-24:00 -> minutes after midnight (24:00 = 1440); -1 when it is not a time of day
function OhMinutes(Text: String): Integer;
var
  P, H, M: Integer;
  HS, MS: String;
begin
  Result := -1;
  Text := Trim(Text);
  P := Pos(':', Text);
  if P = 0 then Exit;
  HS := Copy(Text, 1, P - 1);
  MS := Copy(Text, P + 1, Length(Text));
  if (Length(HS) < 1) or (Length(HS) > 2) or (Length(MS) <> 2) then Exit;
  if (not OhIsDigits(HS)) or (not OhIsDigits(MS)) then Exit;
  H := StrToInt(HS);
  M := StrToInt(MS);
  if (H > 24) or (M > 59) or ((H = 24) and (M <> 0)) then Exit;
  Result := H * 60 + M;
end;

// A9c: "opens at" / "closes at" rounded OUTWARDS to whole hours (opening down, closing up). Equal times, or a closed gap
// the rounding swallows, = open 24 h (Opens = Closes). False when either text is not a time of day.
function OhRound(OpensAt, ClosesAt: String; var Opens, Closes: Integer): Boolean;
var
  O, C, Len, Hours: Integer;
begin
  Result := False;
  O := OhMinutes(OpensAt);
  C := OhMinutes(ClosesAt);
  if (O < 0) or (C < 0) then Exit;
  O := O mod 1440;
  C := C mod 1440;
  Opens := O div 60;
  Len := OhMod1440(C - O);
  if Len = 0 then
    Closes := Opens
  else
  begin
    Hours := ((O mod 60) + Len + 59) div 60;
    if Hours >= 24 then Closes := Opens else Closes := OhMod24(Opens + Hours);
  end;
  Result := True;
end;

// hours the restaurant is open; 24 for Opens = Closes
function OhOpenLength(Opens, Closes: Integer): Integer;
begin
  Result := OhMod24(Closes - Opens);
  if Result = 0 then Result := 24;
end;

// the hour H:00-H+1:00 lies inside the open period
function OhIsOpenHour(Opens, Closes, H: Integer): Boolean;
begin
  Result := OhMod24(H - Opens) < OhOpenLength(Opens, Closes);
end;

// A9c: Windows Update active hours = the open period capped at 18 h, ending at closing
procedure OhActiveHours(Opens, Closes: Integer; var StartH, EndH: Integer);
var
  L: Integer;
begin
  L := OhOpenLength(Opens, Closes);
  if L > 18 then L := 18;
  StartH := OhMod24(Closes - L);
  EndH := Closes;
end;

// A9c: maintenance_hour; WhileOpen = no full closed hour (open 24 h): the page says the backup may run while open
procedure OhMaintenance(Opens, Closes: Integer; var Hour: Integer; var WhileOpen: Boolean);
begin
  WhileOpen := False;
  if OhOpenLength(Opens, Closes) = 24 then
  begin
    Hour := 4;
    WhileOpen := True;
  end
  else if not OhIsOpenHour(Opens, Closes, 4) then
    Hour := 4
  else
    Hour := Closes;
end;
