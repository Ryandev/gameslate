import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { deviceName } from './pairing-names.js';
import { guard } from '@gameslate/sdk';

/*
 * The devices the PC has paired (docs/specs/pairing.md, PAIRING-11..15, 18, 26). The PC's own
 * page adds them with a one-time code; each gets its own secret in the `__Host-gameslate-device`
 * cookie, of which the PC keeps only the hash. Pending codes live in memory only: a restart
 * cancels them.
 */

/** The device cookie's name: browsers take a `__Host-` cookie only over https, with `Secure`,
 * `Path=/` and no `Domain`. */
export const DEVICE_COOKIE = '__Host-gameslate-device';
/** How long an Add a device code works (PAIRING-11). */
export const CODE_LIFETIME_MS = 5 * 60_000;
/** Browsers keep a cookie at most 400 days; a device unseen that long is dropped (PAIRING-15). */
export const DEVICE_LIFETIME_MS = 400 * 24 * 60 * 60_000;
/** Wrong codes one address may spend in a window before it's slowed (PAIRING-26). */
export const WRONG_CODES_ALLOWED = 5;
export const WRONG_CODE_WINDOW_MS = 10 * 60_000;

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

const PairingFileSchema = z.object({ devices: z.array(DeviceRecordSchema) }).strict();

/** A paired device as the PC's own page lists it: never its secret or hash. */
export interface PairedDevice {
    id: string;
    name: string;
    /** wall-clock ms */
    lastSeen: number;
}

/** A pending code as the PC's own page lists it: never the code. */
export interface PendingCode {
    id: string;
    expiresInMs: number;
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

interface Pending {
    id: string;
    hash: Buffer;
    expiresAt: number;
}

interface Throttle {
    wrong: number;
    since: number;
}

export class PairingStore {
    private devicesById = new Map<string, DeviceRecord & { hash: Buffer; written: number }>();
    private pending: Pending[] = [];
    private throttles = new Map<string, Throttle>();
    private readonly file: string;
    private readonly random: (size: number) => Buffer;

    constructor(private readonly opts: PairingStoreOptions) {
        this.file = path.join(opts.configDir, 'pairing.json');
        this.random = opts.random ?? randomBytes;
        for (const d of readPairingFile(this.file)) this.keep(d);
        this.dropUnseen();
    }

    /** Add a device: a new one-time code, valid CODE_LIFETIME_MS (PAIRING-11). */
    addCode(): { id: string; code: string; expiresInMs: number } {
        this.prunePending();
        const code = base64url(this.random(CODE_BYTES));
        const id = this.random(8).toString('hex');
        this.pending.push({
            id,
            hash: hashOf(code),
            expiresAt: this.opts.monotonic() + CODE_LIFETIME_MS,
        });
        return { id, code, expiresInMs: CODE_LIFETIME_MS };
    }

    /** The codes not yet spent, cancelled or expired (PAIRING-13). */
    pendingCodes(): PendingCode[] {
        this.prunePending();
        const at = this.opts.monotonic();
        return this.pending.map(p => ({ id: p.id, expiresInMs: p.expiresAt - at }));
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
     * right code or not.
     */
    spendCode(code: string, address: string, userAgent: string | undefined): SpendOutcome {
        this.prunePending();
        const slowed = this.slowedFor(address);
        if (slowed !== null) return { kind: 'slowed', retryInMs: slowed };
        const found = CODE_PATTERN.test(code) ? this.matchPending(hashOf(code)) : undefined;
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
            name: deviceName(userAgent),
            pairedAt: at,
            lastSeen: at,
        };
        this.keep(record);
        this.save();
        return { kind: 'paired', secret, device: listed(record) };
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
        if (at - found.lastSeen > DEVICE_LIFETIME_MS) {
            this.remove(found.id);
            return null;
        }
        found.lastSeen = at;
        if (at - found.written >= LAST_SEEN_WRITE_EVERY_MS) this.save();
        return listed(found);
    }

    /** Every paired device, most recently seen first (PAIRING-13). */
    devices(): PairedDevice[] {
        this.dropUnseen();
        return [...this.devicesById.values()].map(listed).sort((a, b) => b.lastSeen - a.lastSeen);
    }

    /** Remove: the device's secret is forgotten at once (PAIRING-14). Whether there was one. */
    remove(id: string): boolean {
        if (!this.devicesById.delete(id)) return false;
        this.save();
        return true;
    }

    /** Reset pairing: every device and pending code goes (PAIRING-18). A file that can't be
     * written throws and changes nothing: cleared only in memory, the devices would be refused
     * now and paired again at the next start. */
    reset(): void {
        const devices = [...this.devicesById];
        const pending = this.pending;
        this.devicesById.clear();
        this.pending = [];
        try {
            this.save();
        } catch (e) {
            for (const [id, record] of devices) this.devicesById.set(id, record);
            this.pending = pending;
            throw e;
        }
    }

    private keep(record: DeviceRecord): void {
        this.devicesById.set(record.id, {
            ...record,
            hash: Buffer.from(record.secretHash, 'hex'),
            written: record.lastSeen,
        });
    }

    /* every pending code is compared, as deviceFor's records are */
    private matchPending(hash: Buffer): Pending | undefined {
        let found: Pending | undefined;
        for (const p of this.pending) if (timingSafeEqual(p.hash, hash)) found = p;
        return found;
    }

    private prunePending(): void {
        const at = this.opts.monotonic();
        this.pending = this.pending.filter(p => p.expiresAt > at);
    }

    private dropUnseen(): void {
        const at = this.opts.now();
        let dropped = false;
        for (const d of this.devicesById.values()) {
            if (at - d.lastSeen > DEVICE_LIFETIME_MS) dropped = this.devicesById.delete(d.id);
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
        fs.writeFileSync(fresh, JSON.stringify({ devices }, null, 2), { mode: 0o600 });
        try {
            fs.renameSync(fresh, this.file);
        } catch (e) {
            /* no copy of the devices' hashes left beside the file it couldn't replace */
            fs.rmSync(fresh, { force: true });
            throw e;
        }
    }
}

const listed = (d: DeviceRecord): PairedDevice => ({
    id: d.id,
    name: d.name,
    lastSeen: d.lastSeen,
});

/* No file is no device paired yet. One that can't be read is never taken as none: that would
 * unpair every device silently, so it stops the start and says what to do. */
function readPairingFile(file: string): DeviceRecord[] {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return [];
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
    return parsed.data.devices;
}
