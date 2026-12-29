import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { deviceName } from './names.js';
import { guard } from '@gameslate/sdk';
import { codeMsLeft, type Pending } from './pending-code.js';
import { makeShortDigits, showShortCode, typedDigits } from './short-code.js';

/*
 * The devices the PC has paired (docs/specs/pairing.md, PAIRING-11..15, 18, 26). The PC's own
 * page adds them with a one-time code; each gets its own secret in the `__Host-gameslate-device`
 * cookie, of which the PC keeps only the hash. Pending codes live in memory only: a restart
 * cancels them. The primary (PAIRING-59) is the first device to load GameSlate: a device's record
 * marked in the same file, or the PC's own page, which has no key.
 */

/** The device cookie's name: browsers take a `__Host-` cookie only over https, with `Secure`,
 * `Path=/` and no `Domain`. */
export const DEVICE_COOKIE = '__Host-gameslate-device';
/** How long an Add a device code works, both halves (PAIRING-11, 75). */
export const CODE_LIFETIME_MS = 15 * 60_000;
/** Browsers keep a cookie at most 400 days; a device unseen that long is dropped (PAIRING-15). */
export const DEVICE_LIFETIME_MS = 400 * 24 * 60 * 60_000;
/** Wrong codes one address may spend in a window before it's slowed (PAIRING-26). */
export const WRONG_CODES_ALLOWED = 5;
export const WRONG_CODE_WINDOW_MS = 10 * 60_000;
/** Wrong typed codes, from any addresses together, that end a pending code's typed half; its
 * link keeps working (PAIRING-77). Apart from the per-address limit above. */
export const TYPED_WRONG_CAP = 5;

/* 128-bit codes, 256-bit device secrets, both from crypto.randomBytes (PAIRING-26) */
const CODE_BYTES = 16;
const SECRET_BYTES = 32;
/* a device's last seen is written at most this often: not once per request */
const LAST_SEEN_WRITE_EVERY_MS = 10 * 60_000;
/* addresses whose wrong codes are remembered: past this the oldest are forgotten */
const MAX_THROTTLED_ADDRESSES = 1024;

const base64url = (bytes: Buffer) => bytes.toString('base64url');
const hashOf = (secret: string) => createHash('sha256').update(secret, 'utf8').digest();

/** A code or a secret as GameSlate makes them: base64url of its random bytes. */
const tokenPattern = (bytes: number) =>
    new RegExp(`^[A-Za-z0-9_-]{${Math.ceil((bytes * 4) / 3)}}$`);
const CODE_PATTERN = tokenPattern(CODE_BYTES);
const SECRET_PATTERN = tokenPattern(SECRET_BYTES);

const DeviceRecordSchema = z
    .object({
        id: z.string().regex(/^[0-9a-f]{16}$/),
        secretHash: z.string().regex(/^[0-9a-f]{64}$/),
        name: z.string().max(64),
        pairedAt: z.number(),
        lastSeen: z.number(),
    })
    .strict();
type DeviceRecord = z.infer<typeof DeviceRecordSchema>;

const PrimarySchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('pc'), claimedAt: z.number() }).strict(),
    z
        .object({
            kind: z.literal('device'),
            id: z.string().regex(/^[0-9a-f]{16}$/),
            claimedAt: z.number(),
        })
        .strict(),
]);
type PrimaryRecord = z.infer<typeof PrimarySchema>;

const PairingFileSchema = z
    .object({
        devices: z.array(DeviceRecordSchema),
        primary: PrimarySchema.optional(),
        /* the one-time reset of a GameSlate paired before the primary device is done (PAIRING-66) */
        migrated: z.literal(true).optional(),
    })
    .strict();

/** Who the primary device is (PAIRING-59, 64): none yet, the PC's own page, or a paired device. */
export type Main = { kind: 'none' } | { kind: 'pc' } | { kind: 'device'; id: string };

/** What moving the primary device came to (PAIRING-79): `before` is who it was. */
export type MakeMainOutcome =
    { kind: 'made'; before: Main } | { kind: 'not-paired' } | { kind: 'already' };

/** What a claim came to: the first one wins, the rest are told it's taken (PAIRING-59). */
export type ClaimOutcome =
    { kind: 'claimed'; device: PairedDevice | null; secret: string | null } | { kind: 'taken' };

/** A paired device as the PC's own page lists it: never its secret or hash. */
export interface PairedDevice {
    id: string;
    name: string;
    /** wall-clock ms */
    lastSeen: number;
    /** whether it is the primary device (PAIRING-59) */
    main: boolean;
}

/** A pending code as the PC's own page lists it: never the code. */
export interface PendingCode {
    id: string;
    expiresInMs: number;
    /** whether the typed half is used up by wrong tries; the link still works (PAIRING-77) */
    typedUsedUp: boolean;
}

export type SpendOutcome =
    | { kind: 'paired'; secret: string; device: PairedDevice }
    | { kind: 'refused' }
    | { kind: 'slowed'; retryInMs: number };

export interface PairingStoreOptions {
    configDir: string;
    /** wall-clock ms, for "Last seen" (a time of day) */
    now: () => number;
    /** monotonic ms, for code lifetimes and the throttle (a clock step moves neither) */
    monotonic: () => number;
    /** random bytes; crypto.randomBytes outside tests */
    random?: (size: number) => Buffer;
}

/** a device's `User-Agent`, as it sent it (or none) */
type Agent = string | undefined;

interface Throttle {
    wrong: number;
    since: number;
}

export class PairingStore {
    private devicesById = new Map<string, DeviceRecord & { hash: Buffer; written: number }>();
    private pending: Pending[] = [];
    private primary: PrimaryRecord | null = null;
    /* the primary device a move just demoted: the 400-day clean-up spares it, so the answer that says
     * it stays paired is true and holds no second write (PAIRING-110); the next start drops it
     * if it was never seen again */
    private demoted: string | null = null;
    /* a fresh folder, or one that has had a primary device or a reset, needs no migration */
    private migrated = true;
    private throttles = new Map<string, Throttle>();
    private readonly file: string;
    private readonly random: (size: number) => Buffer;

    constructor(private readonly opts: PairingStoreOptions) {
        this.file = path.join(opts.configDir, 'pairing.json');
        this.random = opts.random ?? randomBytes;
        const stored = readPairingFile(this.file);
        for (const d of stored.devices) this.keep(d);
        this.primary = stored.primary ?? null;
        this.migrated = stored.migrated;
        this.dropUnseen();
    }

    /** Who the primary device is (PAIRING-59). */
    main(): Main {
        const primary = this.primary;
        if (primary === null) return { kind: 'none' };
        return primary.kind === 'pc' ? { kind: 'pc' } : { kind: 'device', id: primary.id };
    }

    /**
     * The PC's own page claims GameSlate (PAIRING-59): it needs no key. The first claim wins and
     * is written before it returns; a write that fails claims nothing and throws.
     */
    claimForPc(): ClaimOutcome {
        if (this.primary !== null) return { kind: 'taken' };
        this.commitClaim(null, { kind: 'pc', claimedAt: this.opts.now() });
        return { kind: 'claimed', device: null, secret: null };
    }

    /** A device on the network claims GameSlate (PAIRING-59): it gets a key as a pairing's, and
     * its record is the primary. A device already paired keeps its own key. */
    claimForDevice(agent: Agent, already: PairedDevice | null, touch?: boolean): ClaimOutcome {
        if (this.primary !== null) return { kind: 'taken' };
        const at = this.opts.now();
        if (already !== null) {
            this.commitClaim(null, { kind: 'device', id: already.id, claimedAt: at });
            return { kind: 'claimed', device: { ...already, main: true }, secret: null };
        }
        const secret = base64url(this.random(SECRET_BYTES));
        const record: DeviceRecord = {
            id: this.random(8).toString('hex'),
            secretHash: hashOf(secret).toString('hex'),
            name: deviceName(agent, touch),
            pairedAt: at,
            lastSeen: at,
        };
        this.commitClaim(record, { kind: 'device', id: record.id, claimedAt: at });
        return { kind: 'claimed', device: this.listedNow(record), secret };
    }

    /**
     * The PC moves the primary device to the paired device `id` (PAIRING-79), in one write that also
     * cancels every pending code. The old primary device stays paired without the primary device's
     * rights. With no primary device yet, the chosen one takes the claim. A file that can't be
     * written throws and changes nothing.
     */
    makeMain(id: string): MakeMainOutcome {
        this.dropUnseen();
        if (!this.devicesById.has(id)) return { kind: 'not-paired' };
        if (this.isMain(id)) return { kind: 'already' };
        const before = this.main();
        this.commitClaim(null, { kind: 'device', id, claimedAt: this.opts.now() }, []);
        this.demoted = before.kind === 'device' ? before.id : null;
        return { kind: 'made', before };
    }

    /** Whether `id` is the primary device, which Remove refuses (PAIRING-60). */
    isMain(id: string): boolean {
        return this.primary?.kind === 'device' && this.primary.id === id;
    }

    /* the claim is in the file before anyone is told: a failed write puts everything back; `pending`
     * is the codes left waiting after it (a move of the primary device cancels them all) */
    private commitClaim(
        record: DeviceRecord | null,
        primary: PrimaryRecord,
        pending = this.pending,
    ): void {
        const [before, waiting] = [this.primary, this.pending];
        [this.primary, this.pending] = [primary, pending];
        if (record !== null) this.keep(record);
        try {
            this.save();
        } catch (e) {
            [this.primary, this.pending] = [before, waiting];
            if (record !== null) this.devicesById.delete(record.id);
            throw e;
        }
    }

    private listedNow(record: DeviceRecord): PairedDevice {
        return listed(record, this.isMain(record.id));
    }

    /** Add a device: a new one-time code and its typed half "1234 5678", both valid
     * CODE_LIFETIME_MS and spent together (PAIRING-11, 75). */
    addCode(): { id: string; code: string; shortCode: string; expiresInMs: number } {
        this.prunePending();
        const code = base64url(this.random(CODE_BYTES));
        const digits = makeShortDigits(this.random);
        const id = this.random(8).toString('hex');
        this.pending.push({
            id,
            hash: hashOf(code),
            shortHash: hashOf(digits),
            typedWrong: 0,
            expiresAt: this.opts.monotonic() + CODE_LIFETIME_MS,
            expiresAtWall: this.opts.now() + CODE_LIFETIME_MS,
        });
        return { id, code, shortCode: showShortCode(digits), expiresInMs: CODE_LIFETIME_MS };
    }

    /** The codes not yet spent, cancelled or expired (PAIRING-13). */
    pendingCodes(): PendingCode[] {
        this.prunePending();
        const at = this.opts.monotonic();
        const wall = this.opts.now();
        return this.pending.map(p => ({
            id: p.id,
            expiresInMs: codeMsLeft(p, at, wall),
            typedUsedUp: p.typedWrong >= TYPED_WRONG_CAP,
        }));
    }

    /** Cancel: the code pairs nothing after. Whether there was one by that id. */
    cancelCode(id: string): boolean {
        const before = this.pending.length;
        this.pending = this.pending.filter(p => p.id !== id);
        return this.pending.length < before;
    }

    /**
     * Spends a code from `address` (PAIRING-11, 26): a code it holds pairs a new device with a
     * new secret, once; anything else is refused, and an address that has spent
     * WRONG_CODES_ALLOWED wrong codes in WRONG_CODE_WINDOW_MS is slowed until the window ends,
     * right code or not. `code` is a link's code or a typed one, told apart by shape
     * (PAIRING-75); a try slowed, or a wrong code of the link's shape, leaves the typed cap's
     * count where it was (PAIRING-77).
     */
    spendCode(code: string, address: string, agent: Agent, touch?: boolean): SpendOutcome {
        this.prunePending();
        const slowed = this.slowedFor(address);
        if (slowed !== null) return { kind: 'slowed', retryInMs: slowed };
        const found = this.findPending(code);
        if (found === undefined) {
            this.countWrong(address);
            return { kind: 'refused' };
        }
        this.pending = this.pending.filter(p => p !== found);
        const secret = base64url(this.random(SECRET_BYTES));
        const at = this.opts.now();
        const record: DeviceRecord = {
            id: this.random(8).toString('hex'),
            secretHash: hashOf(secret).toString('hex'),
            name: deviceName(agent, touch),
            pairedAt: at,
            lastSeen: at,
        };
        this.keep(record);
        this.save();
        return { kind: 'paired', secret, device: this.listedNow(record) };
    }

    /** The paired device a cookie's secret belongs to, or null; seeing it renews "Last seen"
     * (PAIRING-13, 15). */
    deviceFor(secret: string | undefined): PairedDevice | null {
        if (secret === undefined || !SECRET_PATTERN.test(secret)) return null;
        const hash = hashOf(secret);
        let found: (DeviceRecord & { hash: Buffer; written: number }) | undefined;
        /* every record is compared, so the time taken says nothing of which matched */
        for (const d of this.devicesById.values()) if (timingSafeEqual(d.hash, hash)) found = d;
        if (found === undefined) return null;
        const at = this.opts.now();
        /* the primary device never ages out: GameSlate would reopen its claim to anyone (PAIRING-59) */
        if (at - found.lastSeen > DEVICE_LIFETIME_MS && !this.isMain(found.id)) {
            this.drop(found.id);
            return null;
        }
        found.lastSeen = at;
        if (at - found.written >= LAST_SEEN_WRITE_EVERY_MS) this.save();
        return this.listedNow(found);
    }

    /** Every paired device, most recently seen first (PAIRING-13). */
    devices(): PairedDevice[] {
        this.dropUnseen();
        return [...this.devicesById.values()]
            .map(d => this.listedNow(d))
            .sort((a, b) => b.lastSeen - a.lastSeen);
    }

    /** Remove: the device's secret is forgotten at once (PAIRING-14). Whether there was one. The
     * primary device isn't removed here: callers check `isMain` first (PAIRING-60). */
    remove(id: string): boolean {
        guard(!this.isMain(id), 'the primary device is removed by a factory reset, not by Remove');
        return this.drop(id);
    }

    /** Factory reset: every device, the primary device and the record of it, and every pending code
     * go (PAIRING-18, 62), whoever asked. A file that can't be written throws and changes
     * nothing: cleared only in memory, the devices would be refused now and paired again at the
     * next start. */
    reset(): void {
        const devices = [...this.devicesById];
        const pending = this.pending;
        const primary = this.primary;
        this.devicesById.clear();
        this.primary = null;
        const migrated = this.migrated;
        this.migrated = true;
        this.pending = [];
        try {
            this.save();
        } catch (e) {
            for (const [id, record] of devices) this.devicesById.set(id, record);
            this.pending = pending;
            this.primary = primary;
            this.migrated = migrated;
            throw e;
        }
    }

    /**
     * The one-time factory reset of a GameSlate paired before the primary device existed
     * (PAIRING-66): devices, no primary device and no mark in the file that it was done (the mark is
     * written with every file from then on). Nothing else is touched: a fresh folder, one with a
     * primary device, one already migrated, and devices added since all change nothing. A file that can't
     * be written throws and changes nothing. Whether it ran.
     */
    migrateToFirstDevice(): boolean {
        if (this.migrated) return false;
        /* nothing to reset: devices added from now on are written with the mark */
        if (this.primary !== null || this.devicesById.size === 0) {
            this.migrated = true;
            return false;
        }
        this.reset();
        return true;
    }

    /* a device goes, and with it the primary device's claim when it was the one: a primary unseen
     * for 400 days is gone, and GameSlate is fresh again */
    private drop(id: string): boolean {
        if (!this.devicesById.delete(id)) return false;
        this.save();
        return true;
    }

    private keep(record: DeviceRecord): void {
        this.devicesById.set(record.id, {
            ...record,
            hash: Buffer.from(record.secretHash, 'hex'),
            written: record.lastSeen,
        });
    }

    /* the pending code a spent code belongs to: a typed code (eight digits) is held against the
     * cap, a link's code is not */
    private findPending(code: string): Pending | undefined {
        const digits = typedDigits(code);
        if (digits === null)
            return CODE_PATTERN.test(code) ? this.matchPending(hashOf(code), 'hash') : undefined;
        const found = this.matchPending(hashOf(digits), 'shortHash');
        if (found === undefined) {
            this.countTypedWrong();
            return undefined;
        }
        /* a right code whose typed half is used up is refused, but it is a match: it spends none
         * of the other waiting codes' tries */
        return found.typedWrong >= TYPED_WRONG_CAP ? undefined : found;
    }

    /* every wrong typed code counts against every pending code whose typed half is still live */
    private countTypedWrong(): void {
        for (const p of this.pending) if (p.typedWrong < TYPED_WRONG_CAP) p.typedWrong++;
    }

    /* every pending code is compared, as deviceFor's records are */
    private matchPending(hash: Buffer, half: 'hash' | 'shortHash'): Pending | undefined {
        let found: Pending | undefined;
        for (const p of this.pending) if (timingSafeEqual(p[half], hash)) found = p;
        return found;
    }

    private prunePending(): void {
        const at = this.opts.monotonic();
        const wall = this.opts.now();
        this.pending = this.pending.filter(p => codeMsLeft(p, at, wall) > 0);
    }

    private dropUnseen(): void {
        const at = this.opts.now();
        let dropped = false;
        for (const d of this.devicesById.values()) {
            if (at - d.lastSeen > DEVICE_LIFETIME_MS && !this.isMain(d.id) && d.id !== this.demoted)
                dropped = this.devicesById.delete(d.id);
        }
        if (dropped) this.save();
    }

    private slowedFor(address: string): number | null {
        const t = this.throttles.get(address);
        if (t === undefined) return null;
        const left = t.since + WRONG_CODE_WINDOW_MS - this.opts.monotonic();
        if (left <= 0) {
            this.throttles.delete(address);
            return null;
        }
        return t.wrong >= WRONG_CODES_ALLOWED ? left : null;
    }

    private countWrong(address: string): void {
        const t = this.throttles.get(address);
        if (t !== undefined) {
            t.wrong++;
            return;
        }
        if (this.throttles.size >= MAX_THROTTLED_ADDRESSES) {
            const oldest = this.throttles.keys().next().value;
            if (oldest !== undefined) this.throttles.delete(oldest);
        }
        this.throttles.set(address, { wrong: 1, since: this.opts.monotonic() });
    }

    /* written 0600 through a new file moved into place, as the certificates are */
    private save(): void {
        const at = this.opts.now();
        const devices: DeviceRecord[] = [];
        for (const d of this.devicesById.values()) {
            d.written = at;
            devices.push({
                id: d.id,
                secretHash: d.secretHash,
                name: d.name,
                pairedAt: d.pairedAt,
                lastSeen: d.lastSeen,
            });
        }
        fs.mkdirSync(this.opts.configDir, { recursive: true });
        const fresh = `${this.file}.${process.pid}.new`;
        const file = {
            devices,
            ...(this.primary === null ? {} : { primary: this.primary }),
            ...(this.migrated ? { migrated: true } : {}),
        };
        fs.writeFileSync(fresh, JSON.stringify(file, null, 2), { mode: 0o600 });
        try {
            fs.renameSync(fresh, this.file);
        } catch (e) {
            /* no copy of the devices' hashes left beside the file it couldn't replace */
            fs.rmSync(fresh, { force: true });
            throw e;
        }
    }
}

const listed = (d: DeviceRecord, main: boolean): PairedDevice => ({
    id: d.id,
    name: d.name,
    lastSeen: d.lastSeen,
    main,
});

/* No file is no device paired yet. One that can't be read is never taken as none: that would
 * unpair every device silently, so it stops the start and says what to do. */
function readPairingFile(file: string): {
    devices: DeviceRecord[];
    primary?: PrimaryRecord;
    migrated: boolean;
} {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { devices: [], migrated: true };
        throw e;
    }
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        /* Recovered: unparseable text becomes undefined, which fails the schema check below and
         * throws the can't-be-read error */
        json = undefined;
    }
    const parsed = PairingFileSchema.safeParse(json);
    guard(
        parsed.success,
        `GameSlate's paired devices (${file}) can't be read. Remove the file to unpair every device, then pair them again.`,
    );
    const { primary, devices } = parsed.data;
    /* a primary device with no record is a file edited by hand: never taken as "none", which would
     * hand GameSlate to the next device that loads it */
    guard(
        primary?.kind !== 'device' || devices.some(d => d.id === primary.id),
        `GameSlate's paired devices (${file}) name a primary device that isn't listed. Remove the file to start fresh, then pair them again.`,
    );
    return { ...parsed.data, migrated: parsed.data.migrated === true || primary !== undefined };
}
