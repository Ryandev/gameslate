# The OS layer's network view (`Os.network`)

What differs per OS about the network, behind the `Os` interface so the daemon names no OS
(`docs/os.md`, #28 follow-up 2). `mdns.ts`, `network/network-access.ts` and `attach/netcmd-exposure.ts` asked
`process.platform`; they now ask `currentOs().network`. Behaviour is unchanged.

## Decided

- **GameSlate supports Linux and Windows only** (the maintainer, 2026-12-18,
  `plugin-architecture.md`).
- **Which adapter's address a phone is given** is WINDOWS-13 (`windows.md`): not a virtual, VPN or
  link-local one on Windows; Linux leaves out loopback and the container bridges and tunnel.
- **The page's Windows note** keys on `NetworkAccessResponse.pcOs` (`network-access.md`,
  NETWORK-13): the wire value stays `'windows' | 'other'` (the sdk is published).
- **RetroArch's command port is checked for exposure** (NETCMD-18), by `/proc/net/udp` on Linux
  and Windows' own `netstat` by full path (IPv4 and IPv6 tables) on Windows. Windows never starts
  the network commands now (WINMEM-12); the Windows probe stays as it was, tested.

## Criteria

- **OSNET-01** Each OS says which adapters' addresses a phone can be given (`isLanAddress`):
  Linux leaves out `lo`, the bridges of containers and virtual machines (`docker*`, `podman*`,
  `virbr*`, `br-*`, `vboxnet*`) and tunnels by name (`tailscale*`, `wg*`, `tun*`, the VPN makers' own),
  and keeps a plain `br0`; Windows its virtual and VPN adapters by name and any 169.254 address.
  Which of the remaining outside IPv4 addresses is the PC's is OSNET-07 (WINDOWS-10, WINDOWS-13).
- **OSNET-02** What the switch reports of the PC (`pcOs`) comes from the OS: `windows` on
  Windows, `other` on Linux. The daemon names no OS to decide it.
- **OSNET-06** Whether a game is found running or launched through GameSlate (`findsRunningGames`)
  comes from the OS: found running on Windows, launched through GameSlate on Linux. The words of a
  program's permission follow it (SETTINGS-173); the daemon names no OS to decide it.
- **OSNET-07** Among several such addresses the PC's is the one of the adapter that holds a default
  route, the OS's preferred first: the one its router, and so the player's phone, is on. The routes
  are read each time the https names are (at the start, then each minute), Linux's from the kernel's
  table, Windows' from its own `netstat -r -n` by full path (Node has no call that says it). The QR code,
  the certificate and mDNS give the same address. Routes that can't be read leave the last ones
  standing, and with none the first address, as before. An adapter left out by name stays out, so a
  VPN that takes the default route doesn't take the phone's address with it. Only a route to a router
  counts: a tunnel's goes straight into the tunnel, whatever its adapter is called (WireGuard names it
  after the player's own file, "home"). Known limit: a VPN whose route does name a router's address,
  on an adapter with an ordinary name ("Ethernet 3"), reads as a second network card and can win. _(security review,
  2026-12-29: the QR code is by address now, and with a virtual machine or a second adapter it could
  name one no phone reaches)_
- **OSNET-03** Where RetroArch's command port is bound (`udpPortExposure`) is read the OS's own
  way: Linux from the kernel's UDP tables, Windows from `netstat` run by its full path for IPv4
  and IPv6; every interface is `network`, loopback only `loopback`, none `unbound`.
- **OSNET-04** A port that can't be looked up is an error, never `unbound` (fail-loud): Windows
  without `SystemRoot` rejects, naming it.
- **OSNET-05** `mdns.ts`, `attach/netcmd-exposure.ts` and `network/network-access.ts` name no OS: they are off
  `OS_NAME_DEBT` (the lint test fails for a file left on it that no longer needs its place).

## Not in this slice

The tray (`tray/windows-tray.ts`), opening a page and starting a copy (follow-up 3), and the sdk's
`pcOs` values (a wire change needs a publish).
