import type { UpdateRefusal } from '@mabelguide/sdk';
import type { FetchFn } from '../install/fetch-plugin.js';
import type { KnownEntry } from '../install/known-plugins.js';
import {
    checkStatement,
    sha256Hex,
    signedBy,
    UpdateRefused,
    type SeenStatement,
} from '../updates/signed-files.js';
import { fetchReleaseFile, UpdateUnreachable } from '../updates/release-fetch.js';
import {
    listAssetUrl,
    ListEnvelopeSchema,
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
    | 'state-unreadable';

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
    /** the build's own committed statement: the floor of the shared record (PLUGINS-14) */
    floor?: SeenStatement | null;
    /** the core's index: the only ids a list may name, and the pins it can never lower */
    index: readonly KnownEntry[];
    now: () => number;
}

const higherStatement = (a: SeenStatement | null, b: SeenStatement | null): SeenStatement | null =>
    a && b ? (b.serial > a.serial ? b : a) : (a ?? b);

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

async function check(o: ReadListOptions): Promise<ListOutcome> {
    if (o.rootKey === null) return { kind: 'refused', reason: 'no-root-key' };
    try {
        /* the value is dropped on purpose: reading throws when the state is unreadable, which
         * stops the check before anything is asked for; the pair is compared at the write */
        void readListState(o.dir);
    } catch {
        /* Reported: the outcome says the state can't be read, and it is never reset by itself */
        return { kind: 'refused', reason: 'state-unreadable' };
    }
    const get = (name: ListAsset, max: number) =>
        fetchReleaseFile(o.fetch, listAssetUrl(name), max);

    const statementBytes = await get('release-key.json', MAX_SMALL_BYTES);
    const statementSig = await get('release-key.json.sig', MAX_SMALL_BYTES);
    const statement = checkStatement(
        { bytes: statementBytes, signature: statementSig },
        o.rootKey,
        higherStatement(o.record.seen(), o.floor ?? null),
        o.now(),
    );
    o.record.raise({ serial: statement.serial, sha256: sha256Hex(statementBytes) });
    if (statement.releaseKey === null) return { kind: 'refused', reason: 'no-release-key' };

    const bytes = await get('plugin-list.json', MAX_LIST_BYTES);
    const signature = await get('plugin-list.json.sig', MAX_SMALL_BYTES);
    if (!signedBy('pluginList', bytes, signature, statement.releaseKey))
        return { kind: 'refused', reason: 'list-signature' };
    const list = parseList(bytes);
    if (typeof list === 'string') return { kind: 'refused', reason: list };
    if (o.now() > Date.parse(list.expires)) return { kind: 'expired' };

    /* before any entry is used (PLUGINS-17); the pair is compared with what is stored now, not
     * with what was read before the fetches, which another check may since have raised */
    let kept: ReturnType<typeof keepListIfNotLower>;
    try {
        kept = keepListIfNotLower(o.dir, bytes, {
            format: 1,
            statementSerial: statement.serial,
            sequence: list.sequence,
            sha256: sha256Hex(bytes),
            checkedAt: o.now(),
        });
    } catch {
        /* Reported: the outcome says the state can't be read, and it is never reset by itself */
        return { kind: 'refused', reason: 'state-unreadable' };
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
 * so it is read without asking again. Null when none is kept, or the kept file isn't the
 * state's. Throws when the state can't be read. */
export function loadKeptList(dir: string, index: readonly KnownEntry[]): KeptList | null {
    const state = readListState(dir);
    if (state === null) return null;
    const bytes = readKeptBytes(dir, state);
    if (bytes === null) return null;
    const list = parseList(bytes);
    if (typeof list === 'string') return null;
    return { listed: entriesOf(list, index).listed, expiresMs: Date.parse(list.expires) };
}
