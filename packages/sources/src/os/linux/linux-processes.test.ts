import { describe, expect, it } from 'vitest';
import { exeNameOf, type ExeFiles } from './linux-processes.js';

/* /proc as a map: a path with no entry can't be read */
const files = (entries: Record<string, string>): ExeFiles => {
    const read = (file: string) => {
        const entry = entries[file];
        if (entry === undefined) throw new Error(`EACCES ${file}`);
        return entry;
    };
    return { readlink: read, readText: read };
};

describe("a process's program name on Linux", () => {
    it("OSPROC-02: is its executable link's file name", () => {
        expect(
            exeNameOf(7, files({ '/proc/7/exe': '/usr/bin/retroarch', '/proc/7/comm': 'x\n' })),
        ).toBe('retroarch');
    });

    it("OSPROC-02: is its comm when the link can't be read (another user's process)", () => {
        expect(exeNameOf(7, files({ '/proc/7/comm': 'retroarch\n' }))).toBe('retroarch');
    });

    it('OSPROC-02: is nothing once both are gone, so the process is left out of the list', () => {
        expect(exeNameOf(7, files({}))).toBeNull();
    });

    it("OSPROC-02: drops the suffix a replaced binary's link gets", () => {
        expect(exeNameOf(7, files({ '/proc/7/exe': '/usr/bin/retroarch (deleted)' }))).toBe(
            'retroarch',
        );
    });
});
