GameSlate for Windows: a test build
====================================

What it is
----------
GameSlate turns your phone into a second screen for a game you play on this laptop. While you
play Castlevania: Symphony of the Night in RetroArch or DuckStation, it reads the game as it
runs and shows a map, your items and more on your phone, over your home Wi-Fi.

It also reads two PC ports, as their official Windows downloads: Ship of Harkinian 9.3.3 (Ocarina
of Time), and 2 Ship 2 Harkinian 4.0.2 and 5.0.1 (Majora's Mask). Any other version is refused, and
the other PC ports are read on Linux only. GameSlate reads other PlayStation games in RetroArch or
DuckStation too, but none has been seen working on Windows.

Nothing leaves your home network. GameSlate runs on this laptop; your phone opens it like a web
page.

How it reads the game: straight from the emulator's memory while it runs, as speedrun timers
do. It only reads. It opens RetroArch and DuckStation, and reads the memory of a PC game only if it is on GameSlate's own list and you've said yes to that game; no other program's memory is read. Neither emulator
needs a setting changed: GameSlate no longer changes RetroArch's settings.

If RetroArch runs as administrator, GameSlate can't read it: Windows doesn't let a program
started as you look into one started as administrator. Your phone then says "retroarch.exe runs
as administrator". Start RetroArch as yourself (not "Run as administrator", and not from a
shortcut set to run as administrator). Don't start GameSlate as administrator instead: GameSlate
and the plugins it runs would then have administrator rights.

What you need
-------------
- RetroArch with the PCSX-ReARMed core (PlayStation), or DuckStation. PCSX-ReARMed needs no BIOS
  file.
- Your own dump of Castlevania: Symphony of the Night (a .cue and .bin), made from your disc.
  GameSlate doesn't come with the game and can't get it for you.
- Or one of the two PC ports, already set up and running from your own copy of the game. Keep it in
  Games\ShipOfHarkinian or Games\2Ship2Harkinian in your user folder, and GameSlate finds the files
  its maps are built from; from anywhere else it asks before it uses the game's own folder.
- Your phone on the same Wi-Fi as the laptop.

Installing
----------
1. Run GameSlate-<version>-Setup.exe. Check its sha256 against the one you were sent separately
   first: the installer isn't signed, so Windows can't vouch for it.
2. Windows may say "Windows protected your PC" (SmartScreen), because the installer isn't signed
   and Windows doesn't know its publisher. Click "More info", check the app's name is
   GameSlate-<version>-Setup.exe, then click "Run anyway".
3. The installer's first page offers two ways on:
   - Install: no questions and no administrator password. GameSlate goes in your own programs
     folder (AppData\Local\Programs\GameSlate) with a Start menu entry, GameSlate.
   - Advanced install...: choose the folder, and tick "Create a desktop icon" if you want one.
4. The last page has "Run GameSlate now", ticked. Click Finish: GameSlate starts and your browser
   opens GameSlate.

Letting your phone connect
--------------------------
At first GameSlate answers only this laptop, so Windows asks nothing when it starts. To use your
phone, on this laptop press "Connect a phone or tablet" on GameSlate's page (or choose it in the
tray's menu): it lets other devices connect and shows the code to scan. The same switch is in
Settings, the cog: open Settings (the cog), then "Share with another device", and turn on
"Let other devices on this network connect". Your phone then reaches GameSlate on port 4310.

When you turn it on, Windows may ask whether it may use the network. It names GameSlate
(publisher GameSlate, with GameSlate's icon); its path ends in Programs\GameSlate\app\GameSlate.exe.

- On Windows 11 it says "Do you want to allow public and private networks to access this app?",
  with two buttons. Click "Allow".
- On Windows 10 it says "Windows Defender Firewall has blocked some features of this app", with
  tickboxes. Leave "Private networks" ticked and "Public networks" unticked, and click "Allow".
  Then, if your home network is set to "Public" in Windows, your phone can't reach the laptop:
  Settings > Network & internet > Wi-Fi (or Ethernet) > your network > Network profile type:
  Private.

If you clicked Cancel, your phone can't connect: open "Windows Defender Firewall with Advanced
Security", Inbound Rules, delete the "GameSlate" rules that block, then turn the
switch off and on again.

On public Wi-Fi (a café, a hotel, a train), anyone on that network could open GameSlate: turn
the switch off there. It stays as you left it when GameSlate restarts.

Your disc
---------
GameSlate finds your disc by itself: put your Symphony of the Night .cue and .bin together in
your Games\PSX folder (C:\Users\<you>\Games\PSX; make the folder if it isn't there) or ROMs\psx.
GameSlate looks there every few seconds, reads only the start of each disc file to see which
game it is, and says which disc it found in Settings, Connection. If it finds none, or more than
one, or a disc it can't read, the page says so at the top, and so does Settings, Share with
another device. It never asks your browser for a file.

If your disc is somewhere else, you can name it in the setting GAMESLATE_DISC ("Edit environment
variables for your account"), with the full path of its .cue; then GameSlate doesn't look.

Playing
-------
1. Start GameSlate from the Start menu (GameSlate), or the desktop icon if you made one. It lives
   in the tray, by the clock: its icon is a red arrow in a circle. Windows may put it under the
   ^ arrow; drag it onto the taskbar to keep it in sight. A black window flashes open and shut
   as it starts: GameSlate has no window of its own. Then your browser opens GameSlate. Starting
   GameSlate again while it runs opens it in your browser. If another program holds GameSlate's
   port, a window says so and waits for a key: close that program, then start GameSlate again.
2. In the browser, press "Connect a phone or tablet" and scan the code with your phone's camera.
   (Or open Settings (the cog), then "Share with another device". Turn on "Let other
   devices on this network connect" if it's off (see above), then choose "Add a device" and scan
   the code.) Follow the steps on your phone, then type in the eight digits when it asks.
3. Start RetroArch with the PCSX-ReARMed core (or DuckStation) and your Symphony of the Night
   disc, and play. Your phone follows the game.
   For Ship of Harkinian or 2 Ship 2 Harkinian, start the game as you always do. The first time,
   GameSlate asks whether it may read it: press Allow. Its maps are drawn from your own files: open
   Settings (the cog), Games, the game, then "Review files" and "Allow and build". All of them took
   11 to 18 minutes on a Windows 11 laptop with the game closed, and much longer with it running.
   Enemies have health bars there too, but one going down hasn't been watched on Windows yet. Mods
   aren't checked: a modded game may show wrong things.
4. Click GameSlate's tray icon to open GameSlate in your browser again. Right-click it for its
   menu: what it's watching ("Watching Castlevania: Symphony of the Night", or "Waiting for a
   game"), Open GameSlate, Connect a phone or tablet (opens GameSlate with a code to scan), Restart GameSlate (if your phone stops following the game), Reset
   pairing (removes every phone and tablet you added, after asking) and Quit GameSlate, which
   stops it.

Updates
-------
- Updates are off until you turn them on: Settings, Updates. With them on, GameSlate checks
  GameSlate's own releases on GitHub once a day and installs a new build only when its
  signature checks out, never while a game is being read (or at once, when you tap Install
  now). Each check tells GitHub this laptop's internet address. A plugin update that asks to
  read more waits for your yes.
- An update replaces the app folder in GameSlate's folder only. The build before it is kept in
  update\previous. If the new build doesn't start, GameSlate puts the build before it back by
  itself, and Settings, Updates says "GameSlate <version> didn't start, so the version before
  it was put back." That version won't install by itself again; Install now tries it again.
  GameSlate.log says what happened.
- To go back from an update that starts but doesn't work for you: turn Updates off, quit
  GameSlate, rename app to app-broken and update\previous to app.
- A newer installer can be run over this one: it stops GameSlate, keeps your data and settings,
  and replaces the app.

Uninstalling
------------
In GameSlate on this laptop: Settings > Uninstall GameSlate, which lists what goes and asks the
same question about your data. Or Windows' Settings > Apps > Installed apps > GameSlate >
Uninstall (on Windows 10: Apps & features). It stops GameSlate first, then asks "Keep your GameSlate data?": your map builds, notes, settings
and logs. Yes keeps them for the next time you install GameSlate; No deletes them (they are in
%USERPROFILE%\.config\gameslate, .local\share\gameslate and .cache\gameslate, and the logs in
GameSlate's folder). Another copy of GameSlate on this account, an earlier zip, uses the same
data. The firewall rule Windows made when you clicked Allow stays: delete the "GameSlate"
rules in "Windows Defender Firewall with Advanced Security" if you like.

If you used the earlier zip
---------------------------
The installer replaces the zip and its setup. If you ran the zip's Setup-GameSlate.cmd, undo
what it changed before you delete the zip's folder: open a Command Prompt in that folder (in
Explorer, type cmd in the address bar and press Enter) and type

    Setup-GameSlate.cmd -Undo

Windows may first say "Open File - Security Warning: The publisher could not be verified":
choose Run (it says so for any unsigned file from a download). Setup-GameSlate.cmd runs
Setup-GameSlate.ps1 in PowerShell with PowerShell's check for signed scripts turned off for that
one run: the script isn't signed, and PowerShell won't run an unsigned script from a downloaded
zip otherwise. It asks before undoing each change:

- the firewall rules for your phone (their group is "GameSlate");
- the disc it named, in the setting GAMESLATE_NETCMD_DISC (or GAMESLATE_DISC);
- only if an earlier setup changed RetroArch: An earlier GameSlate setup changed RetroArch: it
  turned on RetroArch's network commands in retroarch.cfg and added firewall rules blocking
  their port (UDP 55355). The undo puts the three network command settings back as they were
  before (the rest of retroarch.cfg stays as you have it now), then removes those rules. Close
  RetroArch first. The copy the earlier setup made, retroarch.cfg.gameslate-<date>.bak, is left
  beside retroarch.cfg; delete it when you like.

By hand: delete the firewall rules whose group is "GameSlate" (Windows Defender Firewall with
Advanced Security, Inbound Rules); in "Edit environment variables for your account", delete
GAMESLATE_NETCMD_DISC; and, only if an earlier setup changed RetroArch, turn RetroArch's network
commands off (Settings > Network > Network Commands) before deleting its rules.

If something goes wrong
-----------------------
Tell us what you did and what you saw, and send GameSlate.log from GameSlate's folder
(AppData\Local\Programs\GameSlate, unless you chose another in Advanced install): it's what
GameSlate wrote this time it started. GameSlate.previous.log beside it is the time before. Look
them over first: they may show folder paths with your Windows user name in them, and messages
GameSlate's plugins wrote, which could hold anything a plugin read from the game. If you'd
rather, send only the lines about the problem.
