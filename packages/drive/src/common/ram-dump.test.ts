import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLATFORMS, type Platform } from '@gameslate/sources';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dumpRam, findOpenRam, ramCommand, type ProcFds } from './ram-dump.js';

const RAM_BYTES = 64;

/* a console whose RAM is the first RAM_BYTES of /dev/shm/test_ram */
const testConsole: Platform = {
    id: 'test',
    label: 'Test Console',
    identify: () => null,
    ownsBuildId: () => false,
    ramObject: {
        name: /^\/dev\/shm\/test_ram(?: \(deleted\))?$/,
        label: '/dev/shm/test_ram',
        bytes: RAM_BYTES,
    },
};
const unread: Platform = { ...testConsole, id: 'other', ramObject: undefined };

let root = '';
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/* A fake /proc: process 77's fds are files here, each reading as the link /proc would show. */
function fakeProc(
    fds: Record<
        string,
        {
            link: string;
            bytes?: Uint8Array;
            sameAs?: string;
            /** closed before its link is read, or between that and its stat */
            closes?: 'before link' | 'after link';
        }
    >,
): ProcFds {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ram-dump-'));
    const dir = path.join(root, '77', 'fd');
    fs.mkdirSync(dir, { recursive: true });
    const links = new Map<string, string>();
    const closing = new Map<string, 'before link' | 'after link'>();
    for (const [fd, { link, bytes, sameAs, closes }] of Object.entries(fds)) {
        const file = path.join(dir, fd);
        if (sameAs) fs.linkSync(path.join(dir, sameAs), file);
        else fs.writeFileSync(file, bytes ?? new Uint8Array(8));
        links.set(file, link);
        if (closes) closing.set(file, closes);
    }
    return {
        root,
        readLink: p => {
            const closes = closing.get(p);
            if (closes) fs.rmSync(p);
            const link = closes === 'before link' ? undefined : links.get(p);
            if (link === undefined)
                throw Object.assign(new Error(`ENOENT: ${p}`), { code: 'ENOENT' });
            return link;
        },
    };
}

const ram = Uint8Array.from({ length: RAM_BYTES + 16 }, (_, i) => i);
const holding = <T>(_pid: number, read: () => T) => read();

describe('drive ram', () => {
    it("writes the console's RAM span from the object the emulator has open, and only it", () => {
        const proc = fakeProc({
            '0': { link: '/dev/null' },
            '3': { link: '/home/user/roms/game.iso' },
            '9': { link: '/dev/shm/test_ram (deleted)', bytes: ram },
        });
        const out = path.join(root, 'ram.bin');
        const held: string[] = [];
        const hold = <T>(pid: number, read: () => T) => {
            held.push(`stopped ${pid}`);
            const r = read();
            held.push(`resumed ${pid}`);
            return r;
        };
        expect(dumpRam({ pid: 77, out, hold }, [unread, testConsole], proc)).toEqual({
            platform: 'test',
            object: '/dev/shm/test_ram',
            bytes: RAM_BYTES,
        });
        expect(new Uint8Array(fs.readFileSync(out))).toEqual(ram.subarray(0, RAM_BYTES));
        expect(held).toEqual(['stopped 77', 'resumed 77']);
    });

    it.each(['before link', 'after link'] as const)(
        'passes over an fd the emulator closed while it looked (%s)',
        closes => {
            const proc = fakeProc({
                '4': { link: '/dev/shm/test_ram (deleted)', bytes: ram, closes },
                '5': { link: '/dev/shm/test_ram (deleted)', bytes: ram },
            });
            expect(findOpenRam(77, [testConsole], proc).fdPath).toBe(path.join(root, '77/fd/5'));
        },
    );

    it('says what it wrote, as JSON, for the command line', () => {
        const proc = fakeProc({ '5': { link: '/dev/shm/test_ram (deleted)', bytes: ram } });
        const out = path.join(root, 'ram.bin');
        const said: string[] = [];
        const write = vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
            said.push(String(chunk));
            return true;
        });
        try {
            expect(ramCommand(['77', out], holding, [testConsole], proc)).toBe(0);
        } finally {
            write.mockRestore();
        }
        expect(said.map(line => JSON.parse(line) as unknown)).toEqual([
            { platform: 'test', object: '/dev/shm/test_ram', bytes: RAM_BYTES, out },
        ]);
    });

    it('takes two fds on one object for one', () => {
        const proc = fakeProc({
            '5': { link: '/dev/shm/test_ram (deleted)', bytes: ram },
            '6': { link: '/dev/shm/test_ram (deleted)', sameAs: '5' },
        });
        expect(findOpenRam(77, [testConsole], proc).object.bytes).toBe(RAM_BYTES);
    });

    it.each([
        [
            'no console RAM object open',
            { '3': { link: '/dev/shm/other_mem (deleted)', bytes: ram } },
            'process 77 has no console RAM object open (/dev/shm/test_ram)',
        ],
        [
            'two objects of the name, which the game may use either of',
            {
                '5': { link: '/dev/shm/test_ram (deleted)', bytes: ram },
                '6': { link: '/dev/shm/test_ram', bytes: ram },
            },
            "process 77 has 2 console RAM objects open, so which one the game uses can't be told",
        ],
        [
            "an object shorter than the console's RAM",
            { '5': { link: '/dev/shm/test_ram (deleted)', bytes: ram.subarray(0, 10) } },
            "the RAM object holds 10 bytes, fewer than the console's 64",
        ],
    ])('refuses %s', (_, fds, message) => {
        const proc = fakeProc(fds);
        const out = path.join(root, 'ram.bin');
        expect(() => dumpRam({ pid: 77, out, hold: holding }, [testConsole], proc)).toThrow(
            message,
        );
        expect(fs.existsSync(out)).toBe(false);
    });

    it('never writes over a file that is there', () => {
        const proc = fakeProc({ '5': { link: '/dev/shm/test_ram (deleted)', bytes: ram } });
        const out = path.join(root, 'kept.bin');
        fs.writeFileSync(out, 'kept');
        expect(() => dumpRam({ pid: 77, out, hold: holding }, [testConsole], proc)).toThrow(
            /EEXIST/,
        );
        expect(fs.readFileSync(out, 'utf8')).toBe('kept');
    });

    it.each([
        ['dreamcast', '/dev/shm/dcnzorz_mem (deleted)', 16 * 1024 * 1024],
        ['gamecube', '/dev/shm/dolphin-emu.4242 (deleted)', 24 * 1024 * 1024],
    ])("finds the %s's RAM by the name its platform reads it by", (id, link, bytes) => {
        const proc = fakeProc({ '7': { link, bytes: ram } });
        const open = findOpenRam(77, PLATFORMS, proc);
        expect([open.platform.id, open.object.bytes]).toEqual([id, bytes]);
    });

    it.each([[[]], [['77']], [['x', '/tmp/out.bin']], [['0', '/tmp/out.bin']], [['77', 'a', 'b']]])(
        "doesn't take %j for a pid and a file",
        args => {
            expect(ramCommand(args, holding)).toBeNull();
        },
    );
});
