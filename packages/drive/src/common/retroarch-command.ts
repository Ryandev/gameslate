import { guard } from '@mabelguide/sdk';
import dgram from 'node:dgram';

/*
 * RetroArch's network commands (`network_cmd_enable`, UDP): SAVE_STATE, RESET, PAUSE_TOGGLE,
 * SAVE_FILES … take no answer; VERSION and READ_CORE_MEMORY answer on the sender's socket.
 * Avoid GET_STATUS on 1.22.2: it crashed RetroArch here (a strlcpy from NULL) after a replay.
 */

/** network_cmd_port's default */
export const COMMAND_PORT = 55355;
const REPLY_TIMEOUT_MS = 2000;

/** Sends a command; with `expectReply`, its answer (throws when none comes). */
export async function retroArchCommand(
    command: string,
    { port = COMMAND_PORT, expectReply = false, timeoutMs = REPLY_TIMEOUT_MS } = {},
): Promise<string | null> {
    const socket = dgram.createSocket('udp4');
    try {
        const reply = expectReply
            ? new Promise<string>((resolve, reject) => {
                  const timer = setTimeout(
                      () => reject(new Error(`RetroArch didn't answer ${command} on port ${port}`)),
                      timeoutMs,
                  );
                  socket.on('message', message => {
                      clearTimeout(timer);
                      resolve(message.toString('utf8').trimEnd());
                  });
              })
            : null;
        await new Promise<void>((resolve, reject) =>
            socket.send(command, port, '127.0.0.1', e => (e ? reject(e) : resolve())),
        );
        return reply ? await reply : null;
    } finally {
        socket.close();
    }
}

/** `--port <n>`: RetroArch's network command port, COMMAND_PORT unless given. */
export function portOf(flags: ReadonlyMap<string, string>): number {
    const port = Number(flags.get('port') ?? COMMAND_PORT);
    guard(Number.isInteger(port) && port > 0, `--port ${flags.get('port')} isn't a port`);
    return port;
}
