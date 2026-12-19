import { currentOs, type PortExposure } from '@gameslate/sources';

export type { PortExposure };

/*
 * Whether RetroArch's command port is open to the network (NETCMD-18). RetroArch 1.22.2 binds it
 * to every interface with no authentication, so anyone on the Wi-Fi could run code through it
 * (docs/adversarial-review.md M11). GameSlate doesn't open it, but reads through it, so it says so.
 */

/** Where the port is bound on this machine now, by the OS's own way of asking. */
export function portExposure(port: number): Promise<PortExposure> {
    return currentOs().network.udpPortExposure(port);
}

/** What the player is told when the port is open to the network. */
export function exposedPortWarning(port: number): string {
    return `RetroArch's command port (UDP ${port}) listens on your network: unless a firewall blocks inbound UDP ${port}, anyone on it can read and change the game and run programs on this PC through RetroArch. Block it, or set network_cmd_bind_address = "127.0.0.1" on a RetroArch that has it.`;
}
