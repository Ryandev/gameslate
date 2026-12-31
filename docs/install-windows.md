# Installing Mabel on Windows

Windows is in testing. The phone or tablet must be on the same network as the PC.

Download `Mabel-<version>-Setup.exe` from the
[latest release](https://github.com/mabelguide/mabelguide/releases/latest) and run it. It installs for
you alone, with no administrator prompt, puts Mabel in the tray and opens it in your browser.
The installer is not code-signed, so Windows shows "Windows protected your PC"; check the
`.sha256` file beside the download, then choose "More info" and "Run anyway". On Windows,
Mabel reads PlayStation games in RetroArch or DuckStation, and only Castlevania: Symphony of the
Night has been tried there. It also reads Ship of Harkinian 9.3.3 and
2 Ship 2 Harkinian 4.0.2 and 5.0.1, as their official Windows downloads; any other version is
refused, and the other PC ports are read on Linux only.

Those two PC ports on Windows:

- Start the game as you always do, and press Allow the first time Mabel asks to read it. There is
  no launch option to set.
- Enemies have health bars there too, but one going down hasn't been watched on Windows yet.
- Mabel checks that the program is the official one. It doesn't check mods, and a modded game may
  show wrong things.
- Keep the game in a folder of its own under `Games` in your user folder, such as
  `Games\ShipOfHarkinian`. Mabel asks before it builds maps from it. On the Desktop, in Downloads
  or in Documents it reads the game but builds no maps, since your own files are there.
- Building every map took 11 to 18 minutes on a Windows 11 laptop with the game closed. With the game
  running, Ocarina of Time's took about 50, since a build gives way to its game.
- They have been checked place by place, not played through: later dungeons' items, other forms and
  randomizer files haven't been watched on Windows.

## Connect a phone or tablet

Open Mabel in a browser on the PC, press "Connect a phone or tablet",
or turn on "Let other devices on this network connect" in Settings, Share with another device, and open the link it shows on your phone.
