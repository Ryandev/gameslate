GameSlate for Windows: a test build
====================================

What it is
----------
GameSlate turns your phone into a second screen for a game you play on this laptop. While you
play Castlevania: Symphony of the Night in RetroArch, it reads the game as it runs and shows a
map, your items and more on your phone, over your home Wi-Fi.

Nothing leaves your home network. GameSlate runs on this laptop; your phone opens it like a web
page.

How it reads the game: straight from RetroArch's memory while it runs, as speedrun timers
do. It only reads, and it opens only RetroArch and DuckStation, never another
program. DuckStation works the same way. Neither needs a setting changed.

If RetroArch runs as administrator, GameSlate can't read it: Windows doesn't let a program
started as you look into one started as administrator. Your phone then says "retroarch.exe runs
as administrator". Start RetroArch as yourself (not "Run as administrator", and not from a
shortcut set to run as administrator). The message also offers starting GameSlate as
administrator: better not, as GameSlate and the plugins it runs would then have administrator
rights.

This is a test build:
- It isn't signed, so Windows may warn that it's from an unknown publisher. Check the zip's
  sha256 against the one you were sent separately before you unpack it.
- Updates are off until you turn them on: Settings, Updates. With them on, GameSlate checks
  GameSlate's own releases on GitHub once a day and installs a new build only when its
  signature checks out, never while a game is being read (or at once, when you tap Install
  now). Each check tells GitHub this laptop's internet address. A plugin update that asks to
  read more waits for your yes.
- An update replaces the app folder only. The build before it is kept in update\previous: to go
  back, turn Updates off, quit GameSlate, rename app to app-broken and update\previous to app.
- A change to GameSlate.cmd or the setup script comes as a new zip, said in the release notes.

What you need
-------------
- RetroArch with the PCSX-ReARMed core (PlayStation). PCSX-ReARMed needs no BIOS file.
- Your own dump of Castlevania: Symphony of the Night (a .cue and .bin), made from your disc.
  GameSlate doesn't come with the game and can't get it for you.
- Your phone on the same Wi-Fi as the laptop.

Setting it up (once, before you first start GameSlate)
-------------------------------------------------------
1. Unpack the zip to a folder of your own, for example C:\Games\GameSlate.
2. Close RetroArch.
3. Double-click Setup-GameSlate.cmd. Windows may first say "Open File - Security Warning: The
   publisher could not be verified": choose Run (it says so for any unsigned file from a
   download). Setup-GameSlate.cmd runs Setup-GameSlate.ps1 in PowerShell with PowerShell's
   check for signed scripts turned off for that one run: the script isn't signed, and
   PowerShell won't run an unsigned script from a downloaded zip otherwise ("Run with
   PowerShell" closes at once). It asks before each change, and you can say no to any of them:

   a. Firewall: let devices on your home (private) network reach GameSlate (port 4310), and keep
      public networks (a cafe's Wi-Fi) out. Windows asks you to allow the change
      (administrator).
   b. The disc: pick your Symphony of the Night .cue (or .bin) file.

   The setup no longer changes RetroArch's settings or adds firewall rules for RetroArch.

   An earlier GameSlate setup changed RetroArch: it turned on RetroArch's network commands in
   retroarch.cfg and added firewall rules blocking their port (UDP 55355). If you ran it, the
   setup now offers to undo both first: it puts the three network command settings back as they
   were before (the rest of retroarch.cfg stays as you have it now), then removes those rules.
   Close RetroArch first. The copy the earlier setup made, retroarch.cfg.gameslate-<date>.bak,
   is left beside retroarch.cfg; delete it when you like.

   If your home network is set to "Public" in Windows, your phone can't reach the laptop. The
   setup tells you when it is. To change it: Settings > Network & internet > Wi-Fi (or
   Ethernet) > your network > Network profile type: Private. The setup doesn't change it.

Playing
-------
1. Double-click GameSlate.cmd (choose Run if Windows asks, as for the setup). A black window
   flashes open and shut: GameSlate has no window of its own. It lives in the tray, by the clock:
   its icon is a red arrow in a circle. Windows 11 may put it under the ^ arrow; drag it onto the
   taskbar to keep it in sight. The first time, your browser opens GameSlate by itself.
   Double-clicking GameSlate.cmd again while GameSlate runs opens it in your browser. If another
   program holds GameSlate's port, the window says so and waits for a key: close that program,
   then double-click GameSlate.cmd again.
2. In the browser, open Settings (the cog), then "Share with another device", then
   "Show QR code". Scan it with your phone's camera.
3. Start RetroArch, load the PCSX-ReARMed core and your Symphony of the Night disc, and play.
   Your phone follows the game.
4. Click GameSlate's tray icon to open GameSlate in your browser again. Right-click it for its
   menu: what it's watching ("Watching Castlevania: Symphony of the Night", or "Waiting for a
   game"), Open GameSlate, Restart GameSlate (if your phone stops following the game) and Quit
   GameSlate, which stops it.

If Windows asks whether to let node.exe use the network the first time, choose "Private
networks" only.

What the setup changed, and how to undo it
------------------------------------------
Run the setup with -Undo: open a Command Prompt in this folder (in Explorer, type cmd in the
address bar and press Enter) and type

    Setup-GameSlate.cmd -Undo

It asks before undoing each change. By hand:
- Firewall: open "Windows Defender Firewall with Advanced Security", Inbound Rules, and delete
  the rules whose group is "GameSlate".
- Only if an earlier setup changed RetroArch and you kept its changes: in RetroArch, Settings >
  Network > Network Commands: off, then delete the RetroArch rules in the "GameSlate" group (the
  port stays blocked until the commands are off). -Undo does both.
- The disc: in "Edit environment variables for your account", delete GAMESLATE_NETCMD_DISC.
- GameSlate's own settings live in %USERPROFILE%\.config\gameslate and
  %USERPROFILE%\.local\share\gameslate. Delete them, and this folder, to remove GameSlate.

If you moved or replaced this folder, run the setup again: the phone rule names the node.exe in
this folder.

If something goes wrong
-----------------------
Tell us what you did and what you saw, and send GameSlate.log from GameSlate's folder (this
folder): it's what GameSlate wrote this time it started. GameSlate.previous.log beside it is the
time before. Look them over first: they may show folder paths with your Windows user name in
them, and messages GameSlate's plugins wrote, which could hold anything a plugin read from the
game. If you'd rather, send only the lines about the problem.
