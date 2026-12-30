import { COMMAND_PORT, retroArchCommand } from '../common/retroarch-command.js';
import { guard } from '@mabelguide/sdk';

/* Reading the N64's RAM through RetroArch's READ_CORE_MEMORY, as mupen64plus-next maps it (its
 * words in host order, swapped back here): a quirk of that core, so it lives with the N64. */

/**
 * READ_CORE_MEMORY's answer as bytes. mupen64plus-next maps RDRAM as host (little-endian)
 * words, so the bytes come back reversed within each 4: give an aligned address and length,
 * and the console's big-endian order is restored here.
 */
export function parseCoreMemoryReply(reply: string, address: number, length: number): Buffer {
    const [verb, at, ...bytes] = reply.split(/\s+/);
    guard(
        verb === 'READ_CORE_MEMORY' && Number.parseInt(at ?? '', 16) === address,
        `unexpected answer: ${reply}`,
    );
    guard(
        bytes[0] !== '-1',
        `RetroArch can't read 0x${address.toString(16)}: ${bytes.slice(1).join(' ')}`,
    );
    guard(bytes.length === length, `asked for ${length} bytes, got ${bytes.length}`);
    return Buffer.from(bytes.map(b => Number.parseInt(b, 16))).swap32();
}

const WORD_BYTES = 4;

/** Guest bytes [address, address+length) through READ_CORE_MEMORY, in the console's order. */
export async function readCoreMemory(
    address: number,
    length: number,
    port = COMMAND_PORT,
): Promise<Buffer> {
    guard(
        address % WORD_BYTES === 0 && length % WORD_BYTES === 0,
        'READ_CORE_MEMORY reads whole words here: align the address and length to 4',
    );
    const hex = address.toString(16);
    const reply = await retroArchCommand(`READ_CORE_MEMORY ${hex} ${length}`, {
        port,
        expectReply: true,
    });
    return parseCoreMemoryReply(reply ?? '', address, length);
}
