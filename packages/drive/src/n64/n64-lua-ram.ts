import type { LuaRam } from '../common/bizhawk.js';

/** RDRAM as BizHawk's N64 cores name it: big-endian, as the dumps read it. */
export const N64_LUA_RAM: LuaRam = {
    domain: 'RDRAM',
    base: 0x80000000,
    bytes: 0x800000,
    order: 'be',
    dumpExt: 'rdram',
};
