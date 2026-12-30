import type { ConsoleMemory } from '@mabelguide/sources';
import { guard } from '@mabelguide/sdk';

/** `frame` reads the N64's video registers and framebuffer: refuse another console's memory
 * rather than decode it as an N64 screen. */
export function n64Screen(memory: ConsoleMemory): ConsoleMemory {
    guard(
        memory.byteOrder === 'big',
        "frame reads an N64's screen, and this emulator isn't running an N64 game",
    );
    return memory;
}
