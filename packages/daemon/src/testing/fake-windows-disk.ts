import path from 'node:path';
import { UnreadablePath } from '../game-folders/folder-host.js';
import type { WindowsFs } from '../game-folders/windows-rule.js';

const win = path.win32;

/* A made-up Windows disk: folders and files as Windows spells them, links and junctions (by
 * where they lead), short names, and folders that can't be opened. Names match in any case, as
 * NTFS does; resolving gives each part's own spelling and long name, as Windows' final path. */
export function fakeDisk(opts: {
    folders: string[];
    files?: string[];
    links?: Record<string, string>;
    shortNames?: Record<string, string>;
    denied?: string[];
    /** folders that open but can't be listed */
    unlistable?: string[];
    /** files' contents (any other file reads as empty) */
    texts?: Record<string, string>;
}): WindowsFs {
    const ancestors = (p: string): string[] =>
        win.dirname(p) === p ? [] : [win.dirname(p), ...ancestors(win.dirname(p))];
    const folders = [...opts.folders, ...opts.folders.flatMap(ancestors)];
    const files = [...(opts.files ?? []), ...Object.keys(opts.texts ?? {})];
    const all = [...folders, ...files, ...Object.keys(opts.links ?? {})];
    const key = (p: string) => win.normalize(p).toLowerCase();
    const exact = new Map(all.map(p => [key(p), win.normalize(p)]));
    const links = new Map(Object.entries(opts.links ?? {}).map(([k, v]) => [key(k), v]));
    const shorts = new Map(Object.entries(opts.shortNames ?? {}).map(([k, v]) => [key(k), v]));
    const denied = new Set((opts.denied ?? []).map(key));
    const unlistable = new Set((opts.unlistable ?? []).map(key));
    const fail = (code: string) => Object.assign(new Error(code), { code });
    const realpath = (p: string, depth = 0): string => {
        if (depth > 70) throw fail('ELOOP');
        const [drive, ...parts] = win
            .normalize(p)
            .split('\\')
            .filter(s => s !== '');
        let cur = `${(drive ?? '').toUpperCase()}\\`;
        for (const part of parts) {
            let next = win.join(cur, part);
            next = shorts.get(key(next)) ?? next;
            if (denied.has(key(next))) throw fail('EPERM');
            const target = links.get(key(next));
            if (target !== undefined) {
                cur = realpath(win.resolve(cur, target), depth + 1);
                continue;
            }
            const found = exact.get(key(next));
            if (found === undefined) throw fail('ENOENT');
            cur = found;
        }
        return cur;
    };
    const isFolder = (p: string) => folders.some(f => key(f) === key(p));
    return {
        realpath: p => realpath(p),
        isFolder,
        linkTarget: p => links.get(key(p)) ?? null,
        exists: p => exact.has(key(p)) || links.has(key(p)),
        readText: p => {
            if (denied.has(key(p))) throw fail('EPERM');
            if (!files.some(f => key(f) === key(p))) throw fail('ENOENT');
            return Object.entries(opts.texts ?? {}).find(([f]) => key(f) === key(p))?.[1] ?? '';
        },
        /* a resolved folder's names, in their own spelling */
        list: p => {
            if (denied.has(key(p)) || unlistable.has(key(p))) throw new UnreadablePath(p, 'EPERM');
            if (!isFolder(p)) return null;
            return [...new Set([...exact.values(), ...Object.keys(opts.links ?? {})])]
                .filter(e => win.dirname(e) !== e && key(win.dirname(e)) === key(p))
                .map(e => win.basename(e));
        },
    };
}
