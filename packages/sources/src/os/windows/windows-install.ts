import fs from 'node:fs';
import path from 'node:path';
import { guard, type UninstallInstall } from '@gameslate/sdk';
import type { UninstallRecord } from '../os.js';

/** GameSlate's Inno Setup AppId (GameSlate.iss, `AppId={{…}`): Inno's record of an install,
 * `unins<NNN>.dat`, names the app it uninstalls by it. */
export const INNO_APP_ID = '{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}';
/* the record's header holds the AppId near its start (Inno's TUninstallLogHeader) */
const RECORD_HEAD_BYTES = 512;

/** Whether a record is GameSlate's: its header names GameSlate's AppId (as bytes, in either of
 * the encodings Inno writes text in). */
function isGameSlates(record: UninstallRecord): boolean {
    return (
        record.head.includes(Buffer.from(INNO_APP_ID, 'latin1')) ||
        record.head.includes(Buffer.from(INNO_APP_ID, 'utf16le'))
    );
}

/** What `folder` says about the install: the installer's folder holds Inno's record naming
 * GameSlate, beside the uninstaller it records; another app's uninstaller in the same folder
 * (Advanced install into its folder) is never GameSlate's (UNINSTALL-03, 09). */
export function installIn(
    folder: string,
    recordsIn: (folder: string) => UninstallRecord[],
): { install: UninstallInstall; uninstaller: string | null } {
    const ours = recordsIn(folder).filter(isGameSlates);
    guard(ours.length <= 1, `${folder} holds ${ours.length} uninstall records for GameSlate`);
    const [record] = ours;
    return record
        ? { install: { kind: 'installer', folder }, uninstaller: record.exe }
        : { install: { kind: 'unpacked', folder }, uninstaller: null };
}

/** The `unins<NNN>.dat` records in `folder` whose `unins<NNN>.exe` is there as a plain file:
 * read only their first bytes, never following a link. */
export function readUninstallRecords(folder: string): UninstallRecord[] {
    const records: UninstallRecord[] = [];
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const m = /^(unins\d{3})\.dat$/i.exec(entry.name);
        if (!m || !entry.isFile()) continue;
        const exe = path.join(folder, `${m[1] ?? ''}.exe`);
        if (!isPlainFile(exe)) continue;
        const fd = fs.openSync(path.join(folder, entry.name), 'r');
        try {
            const head = Buffer.alloc(RECORD_HEAD_BYTES);
            const read = fs.readSync(fd, head, 0, RECORD_HEAD_BYTES, 0);
            records.push({ exe, head: head.subarray(0, read) });
        } finally {
            fs.closeSync(fd);
        }
    }
    return records;
}

function isPlainFile(file: string): boolean {
    try {
        return fs.lstatSync(file).isFile();
    } catch (e) {
        /* absent is an answer (no such uninstaller), any other failure isn't */
        if (typeof e === 'object' && e !== null && 'code' in e && e.code === 'ENOENT') return false;
        throw e;
    }
}
