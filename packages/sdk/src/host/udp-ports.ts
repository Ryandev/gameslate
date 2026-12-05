import dgram from 'node:dgram';

/*
 * RetroArch's network commands (55355) and network pad (55400 + player) are UDP ports on
 * localhost. A second RetroArch still holding them takes the route's presses and commands for
 * itself, and the run fails for no visible reason (GoldenEye's route, 2026-12-01).
 */

/** RetroArch's default command port and player 1's network-pad port. */
export const RETROARCH_UDP_PORTS = [55355, 55400] as const;

/* whether a UDP port on localhost can be bound now */
function udpPortFree(port: number): Promise<boolean> {
    return new Promise(resolve => {
        const socket = dgram.createSocket('udp4');
        socket.once('error', () => {
            socket.close();
            resolve(false);
        });
        socket.bind(port, '127.0.0.1', () => socket.close(() => resolve(true)));
    });
}

/** The first of these UDP ports something else holds, or null when all are free. */
export async function firstBusyUdpPort(ports: readonly number[]): Promise<number | null> {
    for (const port of ports) if (!(await udpPortFree(port))) return port;
    return null;
}
