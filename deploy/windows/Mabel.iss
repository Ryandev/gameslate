; Mabel's Windows installer (docs/specs/windows-installer.md, INSTALLER-01..10), built by
; tools/package-windows-installer.mjs with Inno Setup (deploy/windows/innosetup.json):
;   ISCC.exe /DAppVersion=<x.y.z> /DSourceDir=<unpacked Mabel-<x.y.z> folder> /O<out> Mabel.iss
; It installs the tester's zip's own files per user, with no administrator prompt, and asks nothing
; about the game: the disc is found after install (DISC-01..05).

#ifndef AppVersion
  #error Pass /DAppVersion=<x.y.z>
#endif
#ifndef SourceDir
  #error Pass /DSourceDir=<the unpacked Mabel-<version> folder>
#endif
#ifndef PluginsInclude
  #error Pass /DPluginsInclude=<the file tools/package-windows-installer.mjs made: the plugins offered>
#endif

[Setup]
; the id Windows' Apps list knows Mabel by: never change it, or an upgrade installs a second copy
AppId={{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}
AppName=Mabel
AppVersion={#AppVersion}
AppVerName=Mabel {#AppVersion}
AppPublisher=Mabel
AppPublisherURL=https://github.com/mabelguide/mabelguide
AppSupportURL=https://github.com/mabelguide/mabelguide/issues
; per user, never an administrator prompt (INSTALLER-02, 10)
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\Mabel
DefaultGroupName=Mabel
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableReadyPage=yes
; the uninstaller and PrepareToInstall stop Mabel themselves (INSTALLER-07, 09): Restart
; Manager would close any program holding a file, by its own rules
CloseApplications=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=Mabel-{#AppVersion}-Setup
SetupIconFile={#SourceDir}\app\mabel.ico
UninstallDisplayIcon={app}\mabel.ico
UninstallDisplayName=Mabel
; Setup, and an uninstall from Windows' Apps list, write what they did to a file in the player's own
; temp folder; an uninstall from Mabel's own page writes none. Why Windows couldn't be asked is there
; and nowhere else (INSTALLER-16)
SetupLogging=yes
UninstallLogging=yes
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes

[Messages]
WelcomeLabel1=Install Mabel
WelcomeLabel2=Mabel {#AppVersion} turns your phone into a second screen for the game you play on this computer.%n%nInstall puts it in your own programs folder, with a Start menu entry, and asks nothing else.%n%nAdvanced install lets you choose the folder and add a desktop icon.%n%nInstall also adds Mabel's game plugins; Advanced install lets you leave some out, and you can see what each may do in Settings > Plugins.
FinishedLabel=Mabel is installed. It runs in the tray, by the clock, and opens in your browser.%n%nStart it again from the Start menu: Mabel.
ClickNext=Click Install, or Advanced install... to choose the folder, or Cancel to exit Setup.
; under why Setup stopped before copying a file, in place of Inno's "Setup cannot continue. Please
; click Cancel to exit": Back is there, and going on from that page asks again (INSTALLER-16)
CannotContinue=Click Back to try again, or Cancel to exit Setup.

[Tasks]
Name: "desktopicon"; Description: "Create a desktop icon"; Flags: unchecked
; offered only where no Mabel is installed yet (INSTALLER-15): on a second Setup the answer lives in Settings
Name: "keepupdated"; Description: "Keep Mabel up to date"; GroupDescription: "Updates:"; Check: OfferKeepUpdated

[InstallDelete]
; an update's build and the one before it (docs/specs/updates.md, UPDATES-16) give way to this
; installer's (INSTALLER-09). update\state.json stays: it holds the Updates switch, and a second
; Setup must not turn updates back on for someone who turned them off
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\update\next"
Type: filesandordirs; Name: "{app}\update\previous"
Type: filesandordirs; Name: "{app}\update\trial"
Type: filesandordirs; Name: "{app}\update\put-back"
Type: filesandordirs; Name: "{app}\update\incoming-*"

[Files]
; the zip's own files, less the setup script, which the installer replaces (INSTALLER-10)
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "Setup-Mabel.ps1,Setup-Mabel.cmd,plugins-wanted.json"; Flags: recursesubdirs createallsubdirs ignoreversion
; outside app\, which an update replaces whole: the shortcuts' and the Apps list's icon
Source: "{#SourceDir}\app\mabel.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; --open: start Mabel and open the browser, or only open it when it runs (INSTALLER-04)
Name: "{autoprograms}\Mabel"; Filename: "{app}\Mabel.cmd"; Parameters: "--open"; WorkingDir: "{app}"; IconFilename: "{app}\mabel.ico"; Comment: "Start Mabel and open it in your browser"
Name: "{autodesktop}\Mabel"; Filename: "{app}\Mabel.cmd"; Parameters: "--open"; WorkingDir: "{app}"; IconFilename: "{app}\mabel.ico"; Comment: "Start Mabel and open it in your browser"; Tasks: desktopicon

[Run]
; ticked on the last page; a silent install runs nothing (INSTALLER-05)
Filename: "{app}\Mabel.cmd"; Parameters: "--open"; WorkingDir: "{app}"; Description: "Run Mabel now"; Flags: postinstall nowait skipifsilent shellexec runasoriginaluser

[UninstallDelete]
; what Mabel itself made in its folder: an update's build, the one before it (INSTALLER-07)
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\update"
; the plugin choice this installer wrote beside them (PLUGINS-05)
Type: files; Name: "{app}\plugins-wanted.json"
Type: files; Name: "{app}\updates-start-off"

[Code]
const
  WM_COMMAND = $0111;
  { the tray menu's Quit (packages/daemon/src/tray/menu.ts, MENU_IDS) }
  TRAY_QUIT = 3;
  TRAY_CLASS = 'MabelTray';
  STOP_WAIT_MS = 20000;
  POLL_MS = 250;

type
  TPids = array of Cardinal;

var
  AdvancedInstall: Boolean;
  AdvancedButton: TNewButton;
  KeepData: Boolean;
  { the plugins this installer offers (PLUGINS-82), read from the include the build made }
  OfferedIds, OfferedNames, OfferedGames: array of String;
  OfferedItems: array of Integer;
  PermOwner: array of Integer;
  PermText: array of String;
  PluginsPage: TWizardPage;
  PluginList: TNewCheckListBox;
  { whether this run is a first install (PLUGINS-05), set before any file is copied }
  FirstInstall: Boolean;
  { whether the "Keep Mabel up to date" task was offered this run: only where no Mabel is installed yet (INSTALLER-15) }
  UpdatesOffered: Boolean;

function FindWindowExW(Parent, ChildAfter: HWND; ClassName: String; WindowName: Longint): HWND;
  external 'FindWindowExW@user32.dll stdcall';
function GetWindowThreadProcessId(Wnd: HWND; var ProcessId: Cardinal): Cardinal;
  external 'GetWindowThreadProcessId@user32.dll stdcall';
function ReplyMessage(Answer: Longint): BOOL;
  external 'ReplyMessage@user32.dll stdcall';
function GetTickCount(): Longint;
  external 'GetTickCount@kernel32.dll stdcall';

{ ---- the plugins offered, from the index, made at build time (PLUGINS-04, 84) ---- }

procedure AddOffered(Id, Name, Games: String);
var
  N: Integer;
begin
  N := GetArrayLength(OfferedIds);
  SetArrayLength(OfferedIds, N + 1);
  SetArrayLength(OfferedNames, N + 1);
  SetArrayLength(OfferedGames, N + 1);
  SetArrayLength(OfferedItems, N + 1);
  OfferedIds[N] := Id;
  OfferedNames[N] := Name;
  OfferedGames[N] := Games;
end;

{ a permission line of the plugin added last, in the core's words }
procedure AddOfferedPermission(Text: String);
var
  N: Integer;
begin
  N := GetArrayLength(PermText);
  SetArrayLength(PermText, N + 1);
  SetArrayLength(PermOwner, N + 1);
  PermText[N] := Text;
  PermOwner[N] := GetArrayLength(OfferedIds) - 1;
end;

#include PluginsInclude

function OfferedHolds(Id: String): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 0 to GetArrayLength(OfferedIds) - 1 do
    if OfferedIds[I] = Id then Result := True;
end;

function OfferedList(): String;
var
  I: Integer;
begin
  Result := '';
  for I := 0 to GetArrayLength(OfferedIds) - 1 do
  begin
    if I > 0 then Result := Result + ', ';
    Result := Result + OfferedIds[I];
  end;
end;

{ The /PLUGINS= value, and whether one was given (PLUGINS-05, 27). }
function PluginsParam(var Value: String): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do
    if CompareText(Copy(ParamStr(I), 1, 9), '/PLUGINS=') = 0 then
    begin
      Value := Copy(ParamStr(I), 10, Length(ParamStr(I)));
      Result := True;
    end;
end;

{ Splits `List` at commas, trimmed, into the ids it names. }
function SplitIds(List: String): TArrayOfString;
var
  Rest, Piece: String;
  P: Integer;
begin
  SetArrayLength(Result, 0);
  Rest := List;
  while Rest <> '' do
  begin
    P := Pos(',', Rest);
    if P = 0 then P := Length(Rest) + 1;
    Piece := Trim(Copy(Rest, 1, P - 1));
    Rest := Copy(Rest, P + 1, Length(Rest));
    SetArrayLength(Result, GetArrayLength(Result) + 1);
    Result[GetArrayLength(Result) - 1] := Piece;
  end;
end;

{ What is wrong with /PLUGINS= ('' when nothing is): an id the offer does not hold, or one
  twice, with the ids it does hold (PLUGINS-27, 71). }
function PluginsParamProblem(): String;
var
  Value, Seen: String;
  Ids: TArrayOfString;
  I: Integer;
begin
  Result := '';
  if not PluginsParam(Value) then Exit;
  if CompareText(Value, 'none') = 0 then Exit;
  if Trim(Value) = '' then
  begin
    Result := '/PLUGINS= names no plugin. Use /PLUGINS=none for none. Mabel''s installer holds: ' + OfferedList() + '.';
    Exit;
  end;
  Ids := SplitIds(Value);
  Seen := ',';
  for I := 0 to GetArrayLength(Ids) - 1 do
  begin
    if (not OfferedHolds(Ids[I])) or (Pos(',' + Ids[I] + ',', Seen) > 0) then
    begin
      Result := '/PLUGINS= names "' + Ids[I] + '", which Mabel''s installer does not hold (or names twice). Mabel''s installer holds: ' + OfferedList() + '. Use /PLUGINS=none for none.';
      Exit;
    end;
    Seen := Seen + Ids[I] + ',';
  end;
end;

procedure TickAll(Value: Boolean);
var
  I: Integer;
begin
  for I := 0 to GetArrayLength(OfferedItems) - 1 do
    PluginList.Checked[OfferedItems[I]] := Value;
end;

procedure SelectNoneClick(Sender: TObject);
begin
  TickAll(False);
end;

procedure SelectAllClick(Sender: TObject);
begin
  TickAll(True);
end;

{ The Plugins page: a tickbox for each plugin, all ticked, with its games and what it may do. }
procedure MakePluginsPage();
var
  I, J: Integer;
  None, All: TNewButton;
begin
  PluginsPage := CreateCustomPage(wpSelectTasks, 'Game plugins', 'Choose the game plugins to add. You can add or remove them later in Settings > Plugins.');
  PluginList := TNewCheckListBox.Create(PluginsPage);
  PluginList.Parent := PluginsPage.Surface;
  PluginList.Left := 0;
  PluginList.Top := 0;
  PluginList.Width := PluginsPage.SurfaceWidth;
  PluginList.Height := PluginsPage.SurfaceHeight - ScaleY(32);
  for I := 0 to GetArrayLength(OfferedIds) - 1 do
  begin
    OfferedItems[I] := PluginList.AddCheckBox(OfferedNames[I], '', 0, True, True, False, True, nil);
    PluginList.AddGroup('Games: ' + OfferedGames[I], '', 1, nil);
    for J := 0 to GetArrayLength(PermText) - 1 do
      if PermOwner[J] = I then PluginList.AddGroup(PermText[J], '', 1, nil);
  end;
  None := TNewButton.Create(PluginsPage);
  None.Parent := PluginsPage.Surface;
  None.Caption := 'Select none';
  None.Width := ScaleX(100);
  None.Top := PluginList.Height + ScaleY(6);
  None.OnClick := @SelectNoneClick;
  All := TNewButton.Create(PluginsPage);
  All.Parent := PluginsPage.Surface;
  All.Caption := 'Select all';
  All.Width := ScaleX(100);
  All.Top := None.Top;
  All.Left := None.Left + None.Width + ScaleX(8);
  All.OnClick := @SelectAllClick;
end;

{ ---- the welcome page: Install, or Advanced install (INSTALLER-02, 03) ---- }

procedure AdvancedClick(Sender: TObject);
begin
  AdvancedInstall := True;
  WizardForm.NextButton.OnClick(WizardForm.NextButton);
end;

procedure InitializeWizard();
begin
  MakePluginsPage();
  AdvancedButton := TNewButton.Create(WizardForm);
  AdvancedButton.Parent := WizardForm;
  AdvancedButton.Caption := 'Advanced install...';
  AdvancedButton.Width := ScaleX(130);
  AdvancedButton.Height := WizardForm.NextButton.Height;
  AdvancedButton.Top := WizardForm.NextButton.Top;
  AdvancedButton.Left := WizardForm.NextButton.Left - AdvancedButton.Width - ScaleX(8);
  AdvancedButton.OnClick := @AdvancedClick;
  AdvancedButton.Visible := False;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  AdvancedButton.Visible := CurPageID = wpWelcome;
  if CurPageID = wpWelcome then
  begin
    AdvancedInstall := False;
    WizardForm.NextButton.Caption := 'Install';
  end;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
var
  Given: String;
begin
  Result := (not AdvancedInstall) and ((PageID = wpSelectDir) or (PageID = wpSelectTasks) or (PageID = PluginsPage.ID));
  { nothing to choose from: no page }
  if (PageID = PluginsPage.ID) and (GetArrayLength(OfferedIds) = 0) then Result := True;
  { /PLUGINS= already says: nothing to ask }
  if (PageID = PluginsPage.ID) and PluginsParam(Given) then Result := True;
end;

{ ---- stopping the Mabel in this folder, and only it (INSTALLER-07, 09) ---- }

{ The Mabel processes of the folder `Dir`: those whose image is exactly its own
  app\Mabel.exe, or app\node\node.exe for a build from before Mabel.exe (WINDOWS-27),
  never matched by a prefix or a command line (INSTALLER-07). The launcher's cmd.exe ends with
  it, as its exit isn't 75. Raises when Windows can't be asked: StopMabel answers for that. }
function FolderProcesses(Dir: String): TPids;
var
  Locator, Service, Items, Item: Variant;
  I, N: Integer;
  Exe, OldNode, Image: String;
begin
  SetArrayLength(Result, 0);
  Exe := AnsiLowercase(AddBackslash(Dir) + 'app\Mabel.exe');
  OldNode := AnsiLowercase(AddBackslash(Dir) + 'app\node\node.exe');
  { a screen reader or voice control presses a button by a message it waits on, and Windows refuses
    this question while that message is unanswered (INSTALLER-16): answer it first. After a click
    or a key there is none, and this does nothing }
  ReplyMessage(0);
  Locator := CreateOleObject('WbemScripting.SWbemLocator');
  Service := Locator.ConnectServer('.', 'root\CIMV2');
  Items := Service.ExecQuery('SELECT ProcessId, ExecutablePath FROM Win32_Process WHERE Name = ''Mabel.exe'' OR Name = ''node.exe''');
  N := Items.Count;
  for I := 0 to N - 1 do
  begin
    Item := Items.ItemIndex(I);
    if not VarIsNull(Item.ExecutablePath) then
    begin
      Image := AnsiLowercase(Item.ExecutablePath);
      if (Image = Exe) or (Image = OldNode) then
      begin
        SetArrayLength(Result, GetArrayLength(Result) + 1);
        Result[GetArrayLength(Result) - 1] := Item.ProcessId;
      end;
    end;
  end;
end;

function HasPid(Pids: TPids; Pid: Cardinal): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 0 to GetArrayLength(Pids) - 1 do
    if Pids[I] = Pid then Result := True;
end;

{ Posts the tray's Quit to every Mabel tray window owned by one of `Pids`. }
procedure QuitTrays(Pids: TPids);
var
  Wnd: HWND;
  Owner: Cardinal;
begin
  Wnd := FindWindowExW(0, 0, TRAY_CLASS, 0);
  while Wnd <> 0 do
  begin
    Owner := 0;
    GetWindowThreadProcessId(Wnd, Owner);
    if HasPid(Pids, Owner) then
    begin
      Log(Format('Asking Mabel (PID %d) to quit', [Owner]));
      PostMessage(Wnd, WM_COMMAND, TRAY_QUIT, 0);
    end;
    Wnd := FindWindowExW(0, Wnd, TRAY_CLASS, 0);
  end;
end;

procedure EndProcesses(Pids: TPids);
var
  I, Code: Integer;
begin
  for I := 0 to GetArrayLength(Pids) - 1 do
  begin
    Log(Format('Ending Mabel''s process %d: it didn''t quit', [Pids[I]]));
    Exec(ExpandConstant('{sys}\taskkill.exe'), Format('/F /PID %d', [Pids[I]]), '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
end;

{ Waits up to `Ms` for the folder's Mabel to end; returns its processes still running. }
function WaitForFolder(Dir: String; Ms: Integer): TPids;
var
  Waited: Integer;
begin
  Waited := 0;
  Result := FolderProcesses(Dir);
  while (GetArrayLength(Result) > 0) and (Waited < Ms) do
  begin
    Sleep(POLL_MS);
    Waited := Waited + POLL_MS;
    Result := FolderProcesses(Dir);
  end;
end;

{ Whether `FileName` can't be changed: a program runs from it, for Windows lets nobody write to a
  running program's file, or this account may not. }
function CannotChange(FileName: String): Boolean;
var
  Opened: TFileStream;
begin
  Result := False;
  if not FileExists(FileName) then Exit;
  try
    Opened := TFileStream.Create(FileName, fmOpenReadWrite or fmShareDenyNone);
    Opened.Free;
  except
    Result := True;
  end;
end;

{ What to tell the player when Windows can't be asked which programs run: '' when both of Mabel's
  own programs in `Dir` can be changed, so neither runs (INSTALLER-16). }
function UnaskedProblem(Dir: String): String;
begin
  Log('Windows could not be asked which programs run: ' + GetExceptionMessage);
  Result := '';
  if CannotChange(AddBackslash(Dir) + 'app\Mabel.exe') or CannotChange(AddBackslash(Dir) + 'app\node\node.exe') then
    Result := 'Mabel seems to be running, or your account may not change the files in ' + Dir + '. Quit Mabel from its tray icon (right-click, Quit Mabel), then try again. If it isn''t running, ask whoever looks after this computer about that folder.'
  else
    { it may have quit a moment ago: its launcher's cmd.exe ends just after it, as in StopFound }
    Sleep(1000);
end;

{ Stops the Mabel installed in `Dir`: the tray's Quit, then whatever is left after 20 s.
  Returns '' when none of it runs any more, else what to tell the player. }
function StopFound(Dir: String): String;
var
  Left: TPids;
begin
  Result := '';
  Left := FolderProcesses(Dir);
  if GetArrayLength(Left) = 0 then Exit;
  QuitTrays(Left);
  Left := WaitForFolder(Dir, STOP_WAIT_MS);
  if GetArrayLength(Left) > 0 then EndProcesses(Left);
  Left := WaitForFolder(Dir, 5000);
  if GetArrayLength(Left) > 0 then
    Result := 'Mabel is still running and couldn''t be stopped. Quit it from its tray icon (right-click, Quit Mabel), then try again.'
  else
    { its launcher's cmd.exe, whose working folder is this one, ends a moment after it }
    Sleep(1000);
end;

{ StopFound, and a plain sentence where Windows can't be asked which programs run }
function StopMabel(Dir: String): String;
begin
  try
    Result := StopFound(Dir);
  except
    Result := UnaskedProblem(Dir);
  end;
end;

{ Elevated, the install would go into the administrator's folders and start Mabel with its
  rights (INSTALLER-10); a silent one (CI, an administrator's script) goes on. }
function InitializeSetup(): Boolean;
var
  Problem: String;
begin
  Result := True;
  LoadOffer();
  if IsAdmin and not WizardSilent then
  begin
    MsgBox('Start this installer as yourself, not as administrator: Mabel installs for your own account and needs no administrator rights.', mbError, MB_OK);
    Result := False;
    Exit;
  end;
  { an id the offer does not hold stops the install before anything is written (PLUGINS-27) }
  Problem := PluginsParamProblem();
  if Problem <> '' then
  begin
    Log(Problem);
    { a silent install must not wait for an answer (/SUPPRESSMSGBOXES): it exits with the failure }
    SuppressibleMsgBox(Problem, mbError, MB_OK, IDOK);
    Result := False;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  { before any file is copied: an earlier install has an app folder (PLUGINS-05) }
  FirstInstall := not DirExists(AddBackslash(WizardDirValue) + 'app');
  Result := StopMabel(WizardDirValue);
end;

{ ---- the plugin choice file, beside the install's top folder (PLUGINS-05, 71) ---- }

{ A new id for each writing, so a reinstall's choice is read again (PLUGINS-26). }
function NewInstallId(): String;
begin
  Result := Copy(GetSHA256OfString(GetDateTimeString('yyyymmddhhnnss', '-', ':') + IntToStr(GetTickCount()) + WizardDirValue + GetUserNameString), 1, 32);
end;

{ Whether a choice is to be written, and the ids of it (comma separated, '' for none): what
  /PLUGINS= says, else the page's ticks on an Advanced install, else every plugin on a first
  install; a plain update or a silent install with no choice writes nothing. }
function PluginsChoiceToWrite(var Ids: String; var ByDefault: Boolean): Boolean;
var
  Value: String;
  Given: TArrayOfString;
  I: Integer;
begin
  Result := True;
  Ids := '';
  ByDefault := False;
  if PluginsParam(Value) then
  begin
    if CompareText(Value, 'none') <> 0 then
    begin
      Given := SplitIds(Value);
      for I := 0 to GetArrayLength(Given) - 1 do
      begin
        if Ids <> '' then Ids := Ids + ',';
        Ids := Ids + Given[I];
      end;
    end;
  end
  else if AdvancedInstall then
  begin
    for I := 0 to GetArrayLength(OfferedIds) - 1 do
      if PluginList.Checked[OfferedItems[I]] then
      begin
        if Ids <> '' then Ids := Ids + ',';
        Ids := Ids + OfferedIds[I];
      end;
  end
  else if FirstInstall then
  begin
    { nobody chose: "all" is the default, which never replaces a choice already recorded
      (an uninstall that kept the data leaves one, PLUGINS-83) }
    ByDefault := True;
    for I := 0 to GetArrayLength(OfferedIds) - 1 do
    begin
      if Ids <> '' then Ids := Ids + ',';
      Ids := Ids + OfferedIds[I];
    end;
  end
  else
    Result := False;
end;

procedure WritePluginsChoice();
var
  Ids, Json, Quoted, FileName, Mark: String;
  List: TArrayOfString;
  I: Integer;
  ByDefault: Boolean;
begin
  if not PluginsChoiceToWrite(Ids, ByDefault) then Exit;
  Mark := '';
  if ByDefault then Mark := ', "byDefault": true';
  Quoted := '';
  List := SplitIds(Ids);
  for I := 0 to GetArrayLength(List) - 1 do
  begin
    if I > 0 then Quoted := Quoted + ', ';
    Quoted := Quoted + '"' + List[I] + '"';
  end;
  Json := '{"installId": "' + NewInstallId() + '", "ids": [' + Quoted + ']' + Mark + '}';
  FileName := ExpandConstant('{app}\plugins-wanted.json');
  if not SaveStringToFile(FileName, Json, False) then
    SuppressibleMsgBox('Mabel could not save which game plugins you chose (' + FileName + '). It will not add any by itself: add them in Settings > Plugins.', mbError, MB_OK, IDOK);
end;

{ ---- keep Mabel up to date: the choice of a first install (INSTALLER-15) ---- }

{ The task is listed only where the folder holds no Mabel yet. A second Setup never shows it: the
  answer is in Settings, and Setup never writes what Mabel saved there. }
function OfferKeepUpdated(): Boolean;
begin
  Result := not DirExists(AddBackslash(WizardDirValue) + 'app');
  if Result then UpdatesOffered := True;
end;

{ Unticked: an empty file, updates-start-off, beside plugins-wanted.json. Mabel reads that it is
  there, and never writes or removes it. Ticked, or a plain Install, leaves nothing: updates are on. }
procedure WriteUpdatesChoice();
var
  FileName: String;
begin
  if not (UpdatesOffered and FirstInstall) then Exit;
  if WizardIsTaskSelected('keepupdated') then Exit;
  FileName := ExpandConstant('{app}\updates-start-off');
  if not SaveStringToFile(FileName, '', False) then
    SuppressibleMsgBox('Mabel could not save that you turned updates off (' + FileName + '). They are on: turn them off in Settings > Updates.', mbError, MB_OK, IDOK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    WritePluginsChoice();
    WriteUpdatesChoice();
  end;
end;

{ ---- uninstall: stop it, then ask about the data (INSTALLER-07, 08) ---- }

function RemoveDataAsked(): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do
    if CompareText(ParamStr(I), '/REMOVEDATA') = 0 then Result := True;
end;

{ Deletes Mabel's certificates, and says so when they stay (INSTALLER-14): another program
  holding a file there open leaves the key on the PC, and nothing else would tell the player. A
  message when the uninstall is interactive; a note in the home folder (UTF-8, so a path outside the
  ANSI code page reads true) always, which a silent
  uninstall (Mabel's own page) leaves for the player and for CI to find. A removal that
  worked takes an old note away. }
procedure RemoveCertificates();
var
  Folder, Note, Text: String;
begin
  Folder := ExpandConstant('{%USERPROFILE}\.config\mabel\tls');
  Note := ExpandConstant('{%USERPROFILE}\Mabel-certificate-key-left-behind.txt');
  DelTree(Folder, True, True, True);
  if not DirExists(Folder) then
  begin
    DeleteFile(Note);
    Exit;
  end;
  Text :=
    'Mabel could not delete its certificate folder: ' + Folder + #13#10#13#10 +
    'Another program is probably using a file in it. The key in that folder is trusted by every phone ' +
    'or computer where you installed Mabel''s certificate. Close that program, then delete the folder yourself.';
  if not SaveStringsToUTF8File(Note, [Text], False) then
    Text := Text + #13#10#13#10 + 'The note ' + Note + ' could not be written either.';
  SuppressibleMsgBox(Text, mbError, MB_OK, IDOK);
end;

{ After the player's "Are you sure", before any file goes: stop it (an error leaves everything as
  it was), then ask about the data. }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Problem: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    Problem := StopMabel(ExpandConstant('{app}'));
    if Problem <> '' then RaiseException(Problem);
    if RemoveDataAsked() then
      KeepData := False
    else
      KeepData := SuppressibleMsgBox(
        'Keep your Mabel data?' + #13#10#13#10 +
        'Its map builds, notes, settings and logs. Yes keeps them for the next time you install Mabel; No deletes them.' + #13#10#13#10 +
        'Another copy of Mabel on this account (an unpacked zip) uses the same data.',
        mbConfirmation, MB_YESNO, IDYES) = IDYES;
  end;
  if CurUninstallStep <> usPostUninstall then Exit;
  { Mabel's certificate authority goes whatever the data choice: every device that installed
    it trusts its key for any name (INSTALLER-13, docs/specs/pairing.md) }
  RemoveCertificates();
  if not KeepData then
  begin
    DelTree(ExpandConstant('{%USERPROFILE}\.config\mabel'), True, True, True);
    DelTree(ExpandConstant('{%USERPROFILE}\.local\share\mabel'), True, True, True);
    DelTree(ExpandConstant('{%USERPROFILE}\.cache\mabel'), True, True, True);
    DeleteFile(ExpandConstant('{app}\Mabel.log'));
    DeleteFile(ExpandConstant('{app}\Mabel.previous.log'));
  end;
  RemoveDir(ExpandConstant('{app}'));
end;
