; GameSlate's Windows installer (docs/specs/windows-installer.md, INSTALLER-01..10), built by
; tools/package-windows-installer.mjs with Inno Setup (deploy/windows/innosetup.json):
;   ISCC.exe /DAppVersion=<x.y.z> /DSourceDir=<unpacked GameSlate-<x.y.z> folder> /O<out> GameSlate.iss
; It installs the tester's zip's own files per user, with no administrator prompt, and asks nothing
; about the game: the disc is found after install (DISC-01..05).

#ifndef AppVersion
  #error Pass /DAppVersion=<x.y.z>
#endif
#ifndef SourceDir
  #error Pass /DSourceDir=<the unpacked GameSlate-<version> folder>
#endif

[Setup]
; the id Windows' Apps list knows GameSlate by: never change it, or an upgrade installs a second copy
AppId={{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}
AppName=GameSlate
AppVersion={#AppVersion}
AppVerName=GameSlate {#AppVersion}
AppPublisher=GameSlate
AppPublisherURL=https://github.com/Ryandev/gameslate
AppSupportURL=https://github.com/Ryandev/gameslate/issues
; per user, never an administrator prompt (INSTALLER-02, 10)
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\GameSlate
DefaultGroupName=GameSlate
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableReadyPage=yes
; the uninstaller and PrepareToInstall stop GameSlate themselves (INSTALLER-07, 09): Restart
; Manager would close any program holding a file, by its own rules
CloseApplications=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=GameSlate-{#AppVersion}-Setup
SetupIconFile={#SourceDir}\app\gameslate.ico
UninstallDisplayIcon={app}\gameslate.ico
UninstallDisplayName=GameSlate
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes

[Messages]
WelcomeLabel1=Install GameSlate
WelcomeLabel2=GameSlate {#AppVersion} turns your phone into a second screen for the game you play on this computer.%n%nInstall puts it in your own programs folder, with a Start menu entry, and asks nothing else.%n%nAdvanced install lets you choose the folder and add a desktop icon.
FinishedLabel=GameSlate is installed. It runs in the tray, by the clock, and opens in your browser.%n%nStart it again from the Start menu: GameSlate.
ClickNext=Click Install, or Advanced install... to choose the folder, or Cancel to exit Setup.

[Tasks]
Name: "desktopicon"; Description: "Create a desktop icon"; Flags: unchecked

[InstallDelete]
; an update's build and the one before it (docs/specs/updates.md, UPDATES-16) give way to this
; installer's (INSTALLER-09)
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\update"

[Files]
; the zip's own files, less the setup script, which the installer replaces (INSTALLER-10)
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "Setup-GameSlate.ps1,Setup-GameSlate.cmd"; Flags: recursesubdirs createallsubdirs ignoreversion
; outside app\, which an update replaces whole: the shortcuts' and the Apps list's icon
Source: "{#SourceDir}\app\gameslate.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; --open: start GameSlate and open the browser, or only open it when it runs (INSTALLER-04)
Name: "{autoprograms}\GameSlate"; Filename: "{app}\GameSlate.cmd"; Parameters: "--open"; WorkingDir: "{app}"; IconFilename: "{app}\gameslate.ico"; Comment: "Start GameSlate and open it in your browser"
Name: "{autodesktop}\GameSlate"; Filename: "{app}\GameSlate.cmd"; Parameters: "--open"; WorkingDir: "{app}"; IconFilename: "{app}\gameslate.ico"; Comment: "Start GameSlate and open it in your browser"; Tasks: desktopicon

[Run]
; ticked on the last page; a silent install runs nothing (INSTALLER-05)
Filename: "{app}\GameSlate.cmd"; Parameters: "--open"; WorkingDir: "{app}"; Description: "Run GameSlate now"; Flags: postinstall nowait skipifsilent shellexec runasoriginaluser

[UninstallDelete]
; what GameSlate itself made in its folder: an update's build, the one before it (INSTALLER-07)
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\update"

[Code]
const
  WM_COMMAND = $0111;
  { the tray menu's Quit (packages/daemon/src/tray-menu.ts, MENU_IDS) }
  TRAY_QUIT = 3;
  TRAY_CLASS = 'GameSlateTray';
  STOP_WAIT_MS = 20000;
  POLL_MS = 250;

type
  TPids = array of Cardinal;

var
  AdvancedInstall: Boolean;
  AdvancedButton: TNewButton;
  KeepData: Boolean;

function FindWindowExW(Parent, ChildAfter: HWND; ClassName: String; WindowName: Longint): HWND;
  external 'FindWindowExW@user32.dll stdcall';
function GetWindowThreadProcessId(Wnd: HWND; var ProcessId: Cardinal): Cardinal;
  external 'GetWindowThreadProcessId@user32.dll stdcall';

{ ---- the welcome page: Install, or Advanced install (INSTALLER-02, 03) ---- }

procedure AdvancedClick(Sender: TObject);
begin
  AdvancedInstall := True;
  WizardForm.NextButton.OnClick(WizardForm.NextButton);
end;

procedure InitializeWizard();
begin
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
begin
  Result := (not AdvancedInstall) and ((PageID = wpSelectDir) or (PageID = wpSelectTasks));
end;

{ ---- stopping the GameSlate in this folder, and only it (INSTALLER-07, 09) ---- }

{ The GameSlate processes of the folder `Dir`: those whose image is exactly its own
  app\GameSlate.exe, or app\node\node.exe for a build from before GameSlate.exe (WINDOWS-27),
  never matched by a prefix or a command line (INSTALLER-07). The launcher's cmd.exe ends with
  it, as its exit isn't 75. }
function FolderProcesses(Dir: String): TPids;
var
  Locator, Service, Items, Item: Variant;
  I, N: Integer;
  Exe, OldNode, Image: String;
begin
  SetArrayLength(Result, 0);
  Exe := AnsiLowercase(AddBackslash(Dir) + 'app\GameSlate.exe');
  OldNode := AnsiLowercase(AddBackslash(Dir) + 'app\node\node.exe');
  Locator := CreateOleObject('WbemScripting.SWbemLocator');
  Service := Locator.ConnectServer('.', 'root\CIMV2');
  Items := Service.ExecQuery('SELECT ProcessId, ExecutablePath FROM Win32_Process WHERE Name = ''GameSlate.exe'' OR Name = ''node.exe''');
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

{ Posts the tray's Quit to every GameSlate tray window owned by one of `Pids`. }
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
      Log(Format('Asking GameSlate (PID %d) to quit', [Owner]));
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
    Log(Format('Ending GameSlate''s process %d: it didn''t quit', [Pids[I]]));
    Exec(ExpandConstant('{sys}\taskkill.exe'), Format('/F /PID %d', [Pids[I]]), '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
end;

{ Waits up to `Ms` for the folder's GameSlate to end; returns its processes still running. }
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

{ Stops the GameSlate installed in `Dir`: the tray's Quit, then whatever is left after 20 s.
  Returns '' when none of it runs any more, else what to tell the player. }
function StopGameSlate(Dir: String): String;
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
    Result := 'GameSlate is still running and couldn''t be stopped. Quit it from its tray icon (right-click, Quit GameSlate), then try again.'
  else
    { its launcher's cmd.exe, whose working folder is this one, ends a moment after it }
    Sleep(1000);
end;

{ Elevated, the install would go into the administrator's folders and start GameSlate with its
  rights (INSTALLER-10); a silent one (CI, an administrator's script) goes on. }
function InitializeSetup(): Boolean;
begin
  Result := True;
  if IsAdmin and not WizardSilent then
  begin
    MsgBox('Start this installer as yourself, not as administrator: GameSlate installs for your own account and needs no administrator rights.', mbError, MB_OK);
    Result := False;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := StopGameSlate(WizardDirValue);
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

{ Deletes GameSlate's certificates, and says so when they stay (INSTALLER-14): another program
  holding a file there open leaves the key on the PC, and nothing else would tell the player. A
  message when the uninstall is interactive; a note in the home folder (UTF-8, so a path outside the
  ANSI code page reads true) always, which a silent
  uninstall (GameSlate's own page) leaves for the player and for CI to find. A removal that
  worked takes an old note away. }
procedure RemoveCertificates();
var
  Folder, Note, Text: String;
begin
  Folder := ExpandConstant('{%USERPROFILE}\.config\gameslate\tls');
  Note := ExpandConstant('{%USERPROFILE}\GameSlate-certificate-key-left-behind.txt');
  DelTree(Folder, True, True, True);
  if not DirExists(Folder) then
  begin
    DeleteFile(Note);
    Exit;
  end;
  Text :=
    'GameSlate could not delete its certificate folder: ' + Folder + #13#10#13#10 +
    'Another program is probably using a file in it. The key in that folder is trusted by every phone ' +
    'or computer where you installed GameSlate''s certificate. Close that program, then delete the folder yourself.';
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
    Problem := StopGameSlate(ExpandConstant('{app}'));
    if Problem <> '' then RaiseException(Problem);
    if RemoveDataAsked() then
      KeepData := False
    else
      KeepData := SuppressibleMsgBox(
        'Keep your GameSlate data?' + #13#10#13#10 +
        'Its map builds, notes, settings and logs. Yes keeps them for the next time you install GameSlate; No deletes them.' + #13#10#13#10 +
        'Another copy of GameSlate on this account (an unpacked zip) uses the same data.',
        mbConfirmation, MB_YESNO, IDYES) = IDYES;
  end;
  if CurUninstallStep <> usPostUninstall then Exit;
  { GameSlate's certificate authority goes whatever the data choice: every device that installed
    it trusts its key for any name (INSTALLER-13, docs/specs/pairing.md) }
  RemoveCertificates();
  if not KeepData then
  begin
    DelTree(ExpandConstant('{%USERPROFILE}\.config\gameslate'), True, True, True);
    DelTree(ExpandConstant('{%USERPROFILE}\.local\share\gameslate'), True, True, True);
    DelTree(ExpandConstant('{%USERPROFILE}\.cache\gameslate'), True, True, True);
    DeleteFile(ExpandConstant('{app}\GameSlate.log'));
    DeleteFile(ExpandConstant('{app}\GameSlate.previous.log'));
  end;
  RemoveDir(ExpandConstant('{app}'));
end;
