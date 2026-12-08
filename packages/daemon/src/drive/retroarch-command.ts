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

/**
 * READ_CORE_MEMORY's answer as bytes. mupen64plus-next maps RDRAM as host (little-endian)
 * words, so the bytes come back reversed within each 4: give an aligned address and length,
 * and the console's big-endian order is restored here.
 */
export function parseCoreMemoryReply(reply: string, address: number, length: number): Buffer {
    const [verb, at, ...bytes] = reply.split(/\s+/);
    if (verb !== 'READ_CORE_MEMORY' || Number.parseInt(at ?? '', 16) !== address) {
        throw new Error(`unexpected answer: ${reply}`);
    }
    if (bytes[0] === '-1')
        throw new Error(
            `RetroArch can't read 0x${address.toString(16)}: ${bytes.slice(1).join(' ')}`,
        );
    if (bytes.length !== length) throw new Error(`asked for ${length} bytes, got ${bytes.length}`);
    return Buffer.from(bytes.map(b => Number.parseInt(b, 16))).swap32();
}

const WORD_BYTES = 4;

/** Guest bytes [address, address+length) through READ_CORE_MEMORY, in the console's order. */
export async function readCoreMemory(
    address: number,
    length: number,
    port = COMMAND_PORT,
): Promise<Buffer> {
    if (address % WORD_BYTES !== 0 || length % WORD_BYTES !== 0) {
        throw new Error(
            'READ_CORE_MEMORY reads whole words here: align the address and length to 4',
        );
    }
    const hex = address.toString(16);
    const reply = await retroArchCommand(`READ_CORE_MEMORY ${hex} ${length}`, {
        port,
        expectReply: true,
    });
    return parseCoreMemoryReply(reply ?? '', address, length);
}

/** `--port <n>`: RetroArch's network command port, COMMAND_PORT unless given. */
export function portOf(flags: ReadonlyMap<string, string>): number {
    const port = Number(flags.get('port') ?? COMMAND_PORT);
    if (!Number.isInteger(port) || port <= 0)
        throw new Error(`--port ${flags.get('port')} isn't a port`);
    return port;
}
