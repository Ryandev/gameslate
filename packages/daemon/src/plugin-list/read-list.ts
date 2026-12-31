import type { UpdateRefusal } from '@mabelguide/sdk';
import type { FetchFn } from '../install/fetch-plugin.js';
import type { KnownEntry } from '../install/known-plugins.js';
import {
    checkStatement,
    keyIdOf,
    sha256Hex,
    signedBy,
    UpdateRefused,
    type SeenStatement,
} from '../updates/signed-files.js';
import { higherStatement, StatementRecordUnwritable } from '../updates/statement-record.js';
import { fetchReleaseFile, UpdateUnreachable } from '../updates/release-fetch.js';
import {
    listAssetUrl,
    ListEnvelopeSchema,
    listDatesProblem,
    LIST_PRODUCT,
    MAX_LIST_BYTES,
    MAX_SMALL_BYTES,
    readEntry,
    type ListedEntry,
    type EntrySkip,
    type ListAsset,
    type ListEnvelope,
} from './list-file.js';
import {
    keepListIfNotLower,
    ListStateUnwritable,
    readKeptBytes,
    readListState,
    type StatementRecord,
} from './list-state.js';

/*
 * Reading the signed plugin list (PLUGINS-14 to 17). Every check runs in the order the spec
 * gives, and nothing is used before the one before it passes: the statement against the root
 * key and the shared record, the list's signature against the release key, the product, the
 * expiry, the (statement serial, sequence) pair against the stored one, and last each entry. The
 * outcomes are data; the words Settings shows for them are PLUGINS-20's, built later.
 */

export type ListRefusal =
    | UpdateRefusal
    | 'no-root-key'
    | 'list-signature'
    | 'list-invalid'
    | 'wrong-product'
    | 'list-conflict'
    | 'state-unreadable'
    | 'state-unwritable';

export type ListOutcome =
    /** verified and kept (or the same list again): these entries passed every check */
    | { kind: 'current'; sequence: number; listed: ListedEntry[]; skipped: SkippedEntry[] }
    | { kind: 'unreachable'; message: string }
    /** the pair is lower than the one seen */
    | { kind: 'old' }
    | { kind: 'expired' }
    | { kind: 'refused'; reason: ListRefusal };
export type SkippedEntry = { id: string; reason: EntrySkip };

export interface ReadListOptions {
    fetch: FetchFn;
    /** the build's root key (UPDATES-13); null for a build made before the maintainer made one */
    rootKey: string | null;
    /** the install folder holding plugin-list-state.json */
    dir: string;
    record: StatementRecord;
    /** the build's own committed statement: the floor of the shared record (PLUGINS-14); `null`
     * is said on purpose, never left out */
    floor: SeenStatement | null;
    /** the core's index: the only ids a list may name, and the pins it can never lower */
    index: readonly KnownEntry[];
    now: () => number;
}

function parseJson(bytes: Buffer): unknown {
    try {
        return JSON.parse(bytes.toString('utf8'));
    } catch {
        /* Recovered: unparseable bytes yield undefined, which the shape check refuses */
        return undefined;
    }
}

/** The envelope, or the refusal: another product is told from a list of another shape. */
function parseList(bytes: Buffer): ListEnvelope | ListRefusal {
    const json = parseJson(bytes);
    if (typeof json === 'object' && json !== null && 'product' in json) {
        if (json.product !== LIST_PRODUCT) return 'wrong-product';
    }
    const parsed = ListEnvelopeSchema.safeParse(json);
    return parsed.success ? parsed.data : 'list-invalid';
}

/** The entries of a list that passed its checks, each read on its own (PLUGINS-15). */
export function entriesOf(
    list: ListEnvelope,
    index: readonly KnownEntry[],
): { listed: ListedEntry[]; skipped: SkippedEntry[] } {
    const pins = new Map(index.map(k => [k.id, k]));
    const listed: ListedEntry[] = [];
    const skipped: SkippedEntry[] = [];
    for (const raw of list.plugins) {
        const read = readEntry(raw, pins, raw.id);
        if (read.kind === 'ok') listed.push(read.listed);
        else skipped.push({ id: read.id, reason: read.reason });
    }
    return { listed, skipped };
}

/** Both records, read before any request: a damaged one stops the check and is never reset. */
function readRecords(o: ReadListOptions): { kind: 'read'; seen: SeenStatement | null } | Refused {
    try {
        const seen = o.record.seen();
        /* only to learn it can be read: the pair is compared at the write */
        void readListState(o.dir);
        return { kind: 'read', seen };
    } catch {
        /* Reported: the outcome says the state can't be read, and it is never reset by itself */
        return { kind: 'refused', reason: 'state-unreadable' };
    }
}

type Refused = { kind: 'refused'; reason: ListRefusal };

function raiseRecord(
    record: StatementRecord,
    statement: { serial: number; releaseKey: string | null },
    sha256: string,
): Refused | null {
    try {
        const keyId = statement.releaseKey === null ? null : keyIdOf(statement.releaseKey);
        record.raise({ serial: statement.serial, sha256, keyId });
        return null;
    } catch (e) {
        if (!(e instanceof StatementRecordUnwritable)) throw e;
        /* Reported: the outcome says the disk refused the record, and nothing was used */
        return { kind: 'refused', reason: 'state-unwritable' };
    }
}

/** The list and its signature come in two requests, so a publish between them mismatches: once
 * more before refusing, as the updater does. Null: the signature is not the key's. */
async function fetchSignedList(
    get: (name: ListAsset, max: number) => Promise<Buffer>,
    releaseKey: string,
): Promise<{ bytes: Buffer } | null> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const bytes = await get('plugin-list.json', MAX_LIST_BYTES);
        const signature = await get('plugin-list.json.sig', MAX_SMALL_BYTES);
        if (signedBy('pluginList', bytes, signature, releaseKey)) return { bytes };
    }
    return null;
}

async function check(o: ReadListOptions): Promise<ListOutcome> {
    if (o.rootKey === null) return { kind: 'refused', reason: 'no-root-key' };
    const records = readRecords(o);
    if (records.kind === 'refused') return records;
    const { seen } = records;
    const get = (name: ListAsset, max: number) =>
        fetchReleaseFile(o.fetch, listAssetUrl(name), max);

    const statementBytes = await get('release-key.json', MAX_SMALL_BYTES);
    const statementSig = await get('release-key.json.sig', MAX_SMALL_BYTES);
    const statement = checkStatement(
        { bytes: statementBytes, signature: statementSig },
        o.rootKey,
        higherStatement(seen, o.floor),
        o.now(),
    );
    const releaseKey = statement.releaseKey;
    /* raised before a missing key is answered: a revocation is recorded for both roads */
    const unwritable = raiseRecord(o.record, statement, sha256Hex(statementBytes));
    if (unwritable) return unwritable;
    if (releaseKey === null) return { kind: 'refused', reason: 'no-release-key' };

    const fetched = await fetchSignedList(get, releaseKey);
    if (fetched === null) return { kind: 'refused', reason: 'list-signature' };
    const { bytes } = fetched;
    const list = parseList(bytes);
    if (typeof list === 'string') return { kind: 'refused', reason: list };
    if (listDatesProblem(list, o.now()) !== null)
        return { kind: 'refused', reason: 'list-invalid' };
    if (o.now() > Date.parse(list.expires)) return { kind: 'expired' };

    /* before any entry is used (PLUGINS-17); the pair is compared with what is stored now, not
     * with what was read before the fetches, which another check may since have raised */
    let kept: ReturnType<typeof keepListIfNotLower>;
    try {
        kept = keepListIfNotLower(o.dir, bytes, {
            format: 1,
            statementSerial: statement.serial,
            releaseKeyId: keyIdOf(releaseKey),
            sequence: list.sequence,
            sha256: sha256Hex(bytes),
            checkedAt: o.now(),
        });
    } catch (e) {
        /* Reported: the outcome says the state can't be read or written, and it is never reset
         * by itself */
        const reason = e instanceof ListStateUnwritable ? 'state-unwritable' : 'state-unreadable';
        return { kind: 'refused', reason };
    }
    if (kept === 'old') return { kind: 'old' };
    if (kept === 'conflict') return { kind: 'refused', reason: 'list-conflict' };
    return { kind: 'current', sequence: list.sequence, ...entriesOf(list, o.index) };
}

const inFlight = new Map<string, Promise<ListOutcome>>();

/** Asks for the list and checks it. A network failure is `unreachable`; a refused check is
 * `refused`; a bug throws. One check runs per install folder at a time: a caller that comes
 * while one is running gets its outcome (PLUGINS-17). */
export function readPluginList(o: ReadListOptions): Promise<ListOutcome> {
    const running = inFlight.get(o.dir);
    if (running !== undefined) return running;
    const run = readOnce(o).finally(() => inFlight.delete(o.dir));
    inFlight.set(o.dir, run);
    return run;
}

async function readOnce(o: ReadListOptions): Promise<ListOutcome> {
    try {
        return await check(o);
    } catch (e) {
        if (e instanceof UpdateUnreachable) {
            /* Reported: Settings words it as "couldn't fetch the plugin list" (PLUGINS-20) */
            return { kind: 'unreachable', message: e.message };
        }
        if (e instanceof UpdateRefused) {
            /* Reported: the refusal is the outcome, and nothing of the list was used */
            return { kind: 'refused', reason: e.reason };
        }
        throw e;
    }
}

export type KeptList = { listed: ListedEntry[]; expiresMs: number };

/** The last verified list after a restart (PLUGINS-17): its bytes are the ones the state names,
 * so it is read without asking again. Null when none is kept, the kept file isn't the state's,
 * or the newest statement either road verified names another release key or none: a revoked
 * key's list is not offered, nor does its plugin count as pinned, until a good list names it
 * again (PLUGINS-16). A renewal for the same key keeps the list. Throws when the state or the
 * record can't be read. */
export function loadKeptList(
    dir: string,
    index: readonly KnownEntry[],
    record: StatementRecord,
): KeptList | null {
    const state = readListState(dir);
    if (state === null) return null;
    if (record.current()?.keyId !== state.releaseKeyId) return null;
    const bytes = readKeptBytes(dir, state);
    if (bytes === null) return null;
    const list = parseList(bytes);
    if (typeof list === 'string') return null;
    return { listed: entriesOf(list, index).listed, expiresMs: Date.parse(list.expires) };
}
