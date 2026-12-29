/*
 * A small PE32+ file with a CodeView build id, for tests of the code that identifies a program by
 * its file. `salt` changes one byte past the headers, so two files hold the same build id and
 * differ in their hash (a patched copy).
 */
export function fakePe(buildId: string, salt = 0): Buffer {
    const buf = Buffer.alloc(0x600, 0);
    buf.writeUInt16LE(0x5a4d, 0);
    buf.writeUInt32LE(0x80, 0x3c);
    buf.writeUInt32LE(0x00004550, 0x80);
    buf.writeUInt16LE(0x8664, 0x84);
    buf.writeUInt16LE(1, 0x86);
    buf.writeUInt16LE(0xf0, 0x94);
    const opt = 0x98;
    buf.writeUInt16LE(0x020b, opt);
    buf.writeBigUInt64LE(0x140000000n, opt + 24);
    buf.writeUInt32LE(16, opt + 108);
    buf.writeUInt32LE(0x1000, opt + 112 + 6 * 8);
    buf.writeUInt32LE(28, opt + 112 + 6 * 8 + 4);
    const sec = opt + 0xf0;
    buf.write('.rdata', sec, 'ascii');
    buf.writeUInt32LE(0x200, sec + 8);
    buf.writeUInt32LE(0x1000, sec + 12);
    buf.writeUInt32LE(0x200, sec + 16);
    buf.writeUInt32LE(0x400, sec + 20);
    buf.writeUInt32LE(2, 0x400 + 12);
    buf.writeUInt32LE(32, 0x400 + 16);
    buf.writeUInt32LE(0x1040, 0x400 + 20);
    buf.writeUInt32LE(0x440, 0x400 + 24);
    buf.write('RSDS', 0x440, 'ascii');
    Buffer.from(buildId, 'hex').copy(buf, 0x444);
    buf.writeUInt32LE(1, 0x454);
    buf.write('game.pdb\0', 0x458, 'ascii');
    buf.writeUInt8(salt & 0xff, 0x5ff);
    return buf;
}

/** The same image as it sits in memory (sections at their RVAs): the debug directory at 0x1000
 * and the CodeView record at 0x1040, as `buildIdInMemory` reads them. */
export function fakePeImage(buildId: string): Buffer {
    const buf = Buffer.alloc(0x2000, 0);
    buf.writeUInt16LE(0x5a4d, 0);
    buf.writeUInt32LE(0x80, 0x3c);
    buf.writeUInt32LE(0x00004550, 0x80);
    buf.writeUInt16LE(0x8664, 0x84);
    buf.writeUInt16LE(0xf0, 0x94);
    const opt = 0x98;
    buf.writeUInt16LE(0x020b, opt);
    buf.writeUInt32LE(16, opt + 108);
    buf.writeUInt32LE(0x1000, opt + 112 + 6 * 8);
    buf.writeUInt32LE(28, opt + 112 + 6 * 8 + 4);
    buf.writeUInt32LE(2, 0x1000 + 12);
    buf.writeUInt32LE(32, 0x1000 + 16);
    buf.writeUInt32LE(0x1040, 0x1000 + 20);
    buf.write('RSDS', 0x1040, 'ascii');
    Buffer.from(buildId, 'hex').copy(buf, 0x1044);
    buf.write('game.pdb\0', 0x1058, 'ascii');
    return buf;
}
