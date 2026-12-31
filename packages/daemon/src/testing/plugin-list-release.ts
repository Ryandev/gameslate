import { guardNotNull } from '@mabelguide/sdk';
import { KNOWN_PLUGINS, type KnownEntry } from '../install/known-plugins.js';
import type { FakeRoute } from './plugin-release.js';
import { signed, statementFile, type TestKey } from './tester-release.js';

/*
 * Signed plugin lists for the reading side's tests (PLUGINS-24), made with throwaway keys and
 * served by a fake GitHub. Nothing here touches a real key or a network.
 */

const LIST_RELEASE = 'https://github.com/mabelguide/mabelguide/releases/download/plugin-list';

/** The index's first plugin: the id every list in the tests updates. */
export const PIN: KnownEntry = KNOWN_PLUGINS[0] ?? failNoIndex();
function failNoIndex(): never {
    throw new Error('the core index holds no plugin');
}

/** A list entry for `pin`'s plugin at another version, shaped as the index's entries are. */
export function listEntry(version: string, over: Record<string, unknown> = {}) {
    return {
        id: PIN.id,
        repo: PIN.repo,
        version,
        url: `https://github.com/${PIN.repo}/releases/download/v${version}/${PIN.id}-${version}.zip`,
        sha256: 'a'.repeat(64),
        size: 1000,
        manifest: { ...PIN.manifest, version },
        ...over,
    };
}

export interface ListFields {
    product?: string;
    sequence?: number;
    issuedAt?: string;
    expires?: string;
    plugins?: unknown[];
}

export const NEWER = '99.0.0';

export function listBytes(fields: ListFields = {}): Buffer {
    return Buffer.from(
        `${JSON.stringify(
            {
                product: 'mabel-plugin-list',
                sequence: 1,
                issuedAt: '2026-12-31T00:00:00Z',
                expires: '2027-02-28T00:00:00Z',
                plugins: [listEntry(NEWER)],
                ...fields,
            },
            null,
            2,
        )}\n`,
    );
}

export interface PublishedList {
    statementSerial?: number;
    /** signs the statement (the root key, by default) */
    statementKey: TestKey;
    /** the release key the statement names */
    named: TestKey | null;
    /** signs the list (the named release key, by default) */
    listKey?: TestKey;
    list?: Buffer;
    /** a list signed under another kind's label */
    listLabel?: 'statement' | 'manifest' | 'pluginList';
}

/** Puts the four files on the fake release; returns the list's bytes. */
export function publishList(routes: Map<string, FakeRoute>, p: PublishedList): Buffer {
    const statement = statementFile(p.statementSerial ?? 1, p.named?.publicKey ?? null);
    const list = p.list ?? listBytes();
    const listKey = p.listKey ?? p.named;
    guardNotNull(listKey, 'a list needs a key to sign');
    const files: Record<string, Buffer> = {
        'release-key.json': statement,
        'release-key.json.sig': signed('statement', statement, p.statementKey),
        'plugin-list.json': list,
        'plugin-list.json.sig': signed(p.listLabel ?? 'pluginList', list, listKey),
    };
    for (const [name, data] of Object.entries(files)) routes.set(`${LIST_RELEASE}/${name}`, data);
    return list;
}
