import { X509Certificate, createPrivateKey } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { certificateResetAdvice, guard, type AuthorityCheck } from '@mabelguide/sdk';
import {
    MAX_VALID_DAYS,
    NOT_BEFORE_SKEW_MS,
    fingerprintOf,
    makeAuthority,
    signServerCertificate,
    type MadeCertificate,
} from './certificate.js';
import { PRODUCT_NAME } from '../brand.js';

/*
 * Mabel's certificate and the server certificate it signs, kept in Mabel's settings
 * folder (PAIRING-02, docs/specs/pairing.md). Mabel's certificate is made once, the first
 * time https is needed, and remade only when the player asks (`mabel certificate reset`,
 * PAIRING-35): every iPhone and iPad then installs a new one. The server certificate is remade,
 * with a new key, when the names or the address it must hold change, and 30 days before it ends,
 * never past Mabel's certificate's end.
 */

const debug = createDebug('mabel:tls');

export const TLS_FOLDER = 'tls';
const FILES = {
    authorityCert: 'authority.pem',
    authorityKey: 'authority.key',
    serverCert: 'server.pem',
    serverKey: 'server.key',
} as const;
/** Readable only by the player's account (PAIRING-02). */
const KEY_MODE = 0o600;
const FOLDER_MODE = 0o700;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A server certificate this close to its end is remade (PAIRING-02). */
export const REMAKE_BEFORE_END_DAYS = 30;
const AUTHORITY_PREFIX = `${PRODUCT_NAME} on `;
/** X.520's bound for a common name, which the authority's whole name must fit. */
const MAX_AUTHORITY_NAME_CHARS = 64;

/** What the server certificate must hold: the `.local` names (the https name first) and the
 * PC's addresses. */
export interface ServerIdentity {
    dnsNames: readonly string[];
    ipAddresses: readonly string[];
}

export interface CertificateFiles {
    /** Mabel's settings folder: the certificates go in its `tls/` folder. */
    configDir: string;
    /** The system's host name, for Mabel's certificate's name. */
    systemHostname: string;
    /** Milliseconds since the epoch (the wall clock: certificates hold dates). */
    now: () => number;
    /** Mabel's command as this system has it (`Os.mabelCommand`), named in the errors that say what to run
     * (LINUXINSTALL-80). Asked only when one is said. */
    command: () => string;
}

/** `Mabel on <pc> <date made>` (PAIRING-01): the host name with anything PAIRING-28 refuses
 * turned into a hyphen, cut so the whole name fits 64 characters. The date is the PC's own. */
export function authorityNameFor(systemHostname: string, nowMs: number): string {
    const made = new Date(nowMs);
    const date = [
        String(made.getFullYear()).padStart(4, '0'),
        String(made.getMonth() + 1).padStart(2, '0'),
        String(made.getDate()).padStart(2, '0'),
    ].join('-');
    const room = MAX_AUTHORITY_NAME_CHARS - AUTHORITY_PREFIX.length - 1 - date.length;
    const pc = systemHostname
        .replace(/[^A-Za-z0-9 .-]/g, '-')
        .replace(/^[ .-]+/, '')
        .slice(0, room)
        .trimEnd();
    return `${AUTHORITY_PREFIX}${pc === '' ? 'this PC' : pc} ${date}`;
}

/** The server certificate's key and certificate, as a TLS server takes them. */
export interface ServerCredentials {
    key: string;
    cert: string;
}

export class CertificateStore {
    private authority: MadeCertificate | null = null;
    private server: MadeCertificate | null = null;
    /* read once: every request on the network asks for them */
    private authorityRead: { der: Buffer; name: string } | null = null;
    private readonly dir: string;

    constructor(private readonly files: CertificateFiles) {
        this.dir = path.join(files.configDir, TLS_FOLDER);
    }

    /**
     * Loads Mabel's certificate, or makes it when there is none, and makes sure the server
     * certificate holds `identity` and has more than 30 days left (or as long as Mabel's
     * certificate allows): kept when it does, remade when it doesn't. Throws on a Mabel's certificate it can't read: remaking it would make
     * every device install it again, so that is never done quietly.
     */
    prepare(identity: ServerIdentity): 'kept' | 'made' {
        const authority = (this.authority ??= this.loadOrMakeAuthority());
        this.authorityRead ??= readName(authority);
        /* one reading of the clock: the lifetime is worked out from it and signed from it */
        const nowMs = this.files.now();
        const lifetime = serverLifetime(authority, nowMs);
        const kept = this.server ?? this.loadServer();
        const at = { nowMs, newEndsMs: lifetime.endsMs };
        if (kept !== null && serverFits(kept, authority, identity, at)) {
            this.server = kept;
            return 'kept';
        }
        this.server = signServer(
            authority,
            identity,
            { nowMs, days: lifetime.days },
            this.files.command,
        );
        this.writeFiles(serverFiles(this.server));
        debug('made a server certificate for %o', identity);
        return 'made';
    }

    /**
     * Makes a new Mabel's certificate and, when `identity` is given, a new server
     * certificate it signs, and puts them over the old ones (PAIRING-35): the old keys are gone
     * from the folder when this returns. Without `identity` (https hasn't started) the old
     * server certificate goes first, and the next `prepare` makes one. What it replaced, for the
     * devices to remove it by. Throws `ResetNotStarted` when nothing old was replaced yet, and
     * `ResetPartlyDone` when the folder may hold a mix of old and new.
     */
    resetAuthority(identity: ServerIdentity | null): {
        made: AuthorityCheck & { name: string };
        replaced: ReplacedAuthority;
    } {
        const replaced: ReplacedAuthority =
            this.authorityRead === null
                ? this.findStoredAuthority()
                : { kind: 'named', name: this.authorityRead.name };
        const nowMs = this.files.now();
        const authority = makeAuthority({
            name: authorityNameFor(this.files.systemHostname, nowMs),
            now: () => nowMs,
        });
        const server =
            identity === null
                ? null
                : signServer(
                      authority,
                      identity,
                      { nowMs, days: serverLifetime(authority, nowMs).days },
                      this.files.command,
                  );
        try {
            /* the old server certificate, signed by the key being replaced, goes before
             * anything new is written: left behind, a device still trusting the old
             * certificate would trust it */
            if (server === null) this.removeServerFiles();
            this.writeFiles([
                [FILES.authorityKey, authority.privateKeyPem],
                [FILES.authorityCert, authority.certificatePem],
                ...(server === null ? [] : serverFiles(server)),
            ]);
        } catch (e) {
            if (e instanceof ResetPartlyDone) throw e;
            throw new ResetNotStarted(
                `${PRODUCT_NAME} couldn't write its new certificate, so the old one stays: ${errorText(e)}`,
            );
        }
        this.authority = authority;
        this.authorityRead = readName(authority);
        this.server = server;
        return { made: checkOf(authority, this.files.now()), replaced };
    }

    /** Mabel's certificate as a device lists and checks it (PAIRING-20), and whether it
     * ends before a server certificate made now, at its full lifetime, would (PAIRING-35: the
     * player is told to make a new one); null before `prepare`. */
    findAuthorityCheck(): (AuthorityCheck & { name: string }) | null {
        return this.authority === null ? null : checkOf(this.authority, this.files.now());
    }

    /** The server certificate, for the TLS server. Throws before `prepare`. */
    serverCredentials(): ServerCredentials {
        guard(this.server !== null, 'the server certificate is not made yet');
        return { key: this.server.privateKeyPem, cert: this.server.certificatePem };
    }

    /** Mabel's certificate as DER (PAIRING-30), or null before `prepare`. */
    findAuthorityDer(): Buffer | null {
        return this.authorityRead?.der ?? null;
    }

    /** Mabel's certificate's name, as a device lists it, or null before `prepare`. */
    findAuthorityName(): string | null {
        return this.authorityRead?.name ?? null;
    }

    private loadOrMakeAuthority(): MadeCertificate {
        const certFile = path.join(this.dir, FILES.authorityCert);
        const keyFile = path.join(this.dir, FILES.authorityKey);
        const hasCert = fs.existsSync(certFile);
        guard(
            hasCert === fs.existsSync(keyFile),
            `${PRODUCT_NAME}'s certificate is half there: ${hasCert ? keyFile : certFile} is missing. Restore it, or remove ${this.dir} to make a new one (every device then installs it again).`,
        );
        if (hasCert) return readAuthority(certFile, keyFile);
        const made = makeAuthority({
            name: authorityNameFor(this.files.systemHostname, this.files.now()),
            now: this.files.now,
        });
        this.writeFiles([
            [FILES.authorityKey, made.privateKeyPem],
            [FILES.authorityCert, made.certificatePem],
        ]);
        console.warn(
            `[mabel] made ${PRODUCT_NAME}'s certificate; its fingerprint is ${made.fingerprint}`,
        );
        return made;
    }

    /* The Mabel's certificate on disk, before a reset: none, or one that can't be read
     * (often why it is reset), or its name. */
    private findStoredAuthority(): ReplacedAuthority {
        const file = path.join(this.dir, FILES.authorityCert);
        if (!fs.existsSync(file)) return { kind: 'none' };
        try {
            return {
                kind: 'named',
                name: readName({ certificatePem: fs.readFileSync(file, 'utf8') }).name,
            };
        } catch (e) {
            /* Recovered: an unreadable certificate is returned as 'unreadable' with the reason
             * for the caller to show */
            return { kind: 'unreadable', why: errorText(e) };
        }
    }

    private removeServerFiles(): void {
        fs.rmSync(path.join(this.dir, FILES.serverKey), { force: true });
        fs.rmSync(path.join(this.dir, FILES.serverCert), { force: true });
    }

    /* A server certificate that can't be read is remade: it is Mabel's own, and a new one
     * costs a device nothing that trusts Mabel's certificate. */
    private loadServer(): MadeCertificate | null {
        const certFile = path.join(this.dir, FILES.serverCert);
        const keyFile = path.join(this.dir, FILES.serverKey);
        if (!fs.existsSync(certFile) || !fs.existsSync(keyFile)) return null;
        try {
            return readPair(certFile, keyFile);
        } catch (e) {
            /* Recovered: an unreadable kept certificate is remade by the caller (null), the
             * reason is logged */
            debug('remaking the server certificate, the kept one is unreadable: %s', String(e));
            return null;
        }
    }

    /* Every file is written in full beside its old one first, made 0600 from the start, then
     * each is moved over it: a key is never readable by others, not even for a moment, an old
     * file's looser mode is never kept, and a failed write leaves the old set whole and no new
     * key behind. A move replaces the old file, so its key is gone from the folder, never left
     * as a copy. */
    private writeFiles(files: ReadonlyArray<readonly [string, string]>): void {
        fs.mkdirSync(this.dir, { recursive: true, mode: FOLDER_MODE });
        const targets = files.map(([name, text]) => ({ file: path.join(this.dir, name), text }));
        const written: string[] = [];
        try {
            for (const { file, text } of targets) {
                /* a leftover from a write that died is removed, never opened: `wx` makes the file new */
                fs.rmSync(newFileOf(file), { force: true });
                written.push(file);
                fs.writeFileSync(newFileOf(file), text, { mode: KEY_MODE, flag: 'wx' });
            }
        } catch (e) {
            for (const file of written) fs.rmSync(newFileOf(file), { force: true });
            throw e;
        }
        let moved = 0;
        try {
            for (const file of written) {
                fs.renameSync(newFileOf(file), file);
                moved += 1;
            }
        } catch (e) {
            for (const file of written.slice(moved)) fs.rmSync(newFileOf(file), { force: true });
            if (moved === 0) throw e;
            throw new ResetPartlyDone(
                `${PRODUCT_NAME}'s certificates in ${this.dir} are only partly replaced (${errorText(e)}). Run \`${this.files.command()} certificate reset\` again.`,
            );
        }
    }
}

/** What a reset replaced (PAIRING-35): no Mabel's certificate, one that couldn't be read
 * (and why), or the one of this name. */
export type ReplacedAuthority =
    { kind: 'none' } | { kind: 'unreadable'; why: string } | { kind: 'named'; name: string };

/** A reset that failed before anything old was replaced: the old certificates stay. */
export class ResetNotStarted extends Error {}

/** A reset that failed while moving the new files over the old: the folder may hold a mix. */
export class ResetPartlyDone extends Error {}

function checkOf(authority: MadeCertificate, nowMs: number): AuthorityCheck & { name: string } {
    return {
        name: readName(authority).name,
        fingerprint: authority.fingerprint,
        validUntil: new X509Certificate(authority.certificatePem).validToDate
            .toISOString()
            .slice(0, 10),
        endsEarly: serverLifetime(authority, nowMs).days < MAX_VALID_DAYS,
    };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** How long a server certificate made at `nowMs` may run: MAX_VALID_DAYS, or the whole days
 * left before Mabel's certificate ends (PAIRING-35); 0 or less when not one is. */
function serverLifetime(
    authority: Pick<MadeCertificate, 'certificatePem'>,
    nowMs: number,
): { days: number; endsMs: number } {
    const startsMs = nowMs - NOT_BEFORE_SKEW_MS;
    const authorityEndsMs = new X509Certificate(authority.certificatePem).validToDate.getTime();
    const days = Math.min(MAX_VALID_DAYS, Math.floor((authorityEndsMs - startsMs) / DAY_MS));
    return { days, endsMs: startsMs + days * DAY_MS };
}

function signServer(
    authority: MadeCertificate,
    identity: ServerIdentity,
    { nowMs, days }: { nowMs: number; days: number },
    command: () => string,
): MadeCertificate {
    if (days < 1) {
        const ends = new X509Certificate(authority.certificatePem).validToDate;
        throw new Error(
            `${PRODUCT_NAME}'s certificate ends on ${ends.toISOString().slice(0, 10)}, too soon to sign a server certificate. ${certificateResetAdvice(command())}`,
        );
    }
    return signServerCertificate({
        authority,
        dnsNames: identity.dnsNames,
        ipAddresses: identity.ipAddresses,
        validDays: days,
        now: () => nowMs,
    });
}

const serverFiles = (server: MadeCertificate): Array<readonly [string, string]> => [
    [FILES.serverKey, server.privateKeyPem],
    [FILES.serverCert, server.certificatePem],
];

/* Whether a kept server certificate still serves: signed by this authority, holding these
 * names, not ended, and more than 30 days from its end unless a new one couldn't end later
 * (Mabel's certificate ends first, PAIRING-35), which would remake it every minute. */
function serverFits(
    server: MadeCertificate,
    authority: MadeCertificate,
    identity: ServerIdentity,
    { nowMs, newEndsMs }: { nowMs: number; newEndsMs: number },
): boolean {
    const cert = new X509Certificate(server.certificatePem);
    const endsMs = cert.validToDate.getTime();
    if (endsMs <= nowMs) return false;
    const nearEnd = endsMs - nowMs <= REMAKE_BEFORE_END_DAYS * DAY_MS;
    if (nearEnd && newEndsMs > endsMs + DAY_MS) return false;
    if (!cert.checkIssued(new X509Certificate(authority.certificatePem))) return false;
    return sameNames(cert, identity);
}

/** Mabel's certificate as DER, and its common name (makeAuthority's name alone). */
function readName(authority: Pick<MadeCertificate, 'certificatePem'>): {
    der: Buffer;
    name: string;
} {
    const cert = new X509Certificate(authority.certificatePem);
    const name = /^CN=(.*)$/.exec(cert.subject)?.[1];
    guard(name !== undefined, `${PRODUCT_NAME}'s certificate has no name: ${cert.subject}`);
    return { der: cert.raw, name };
}

/** Whether the certificate's SAN holds exactly these names and addresses. */
function sameNames(cert: X509Certificate, identity: ServerIdentity): boolean {
    const held = (cert.subjectAltName ?? '').split(', ').filter(Boolean);
    const wanted = identity.dnsNames.length + identity.ipAddresses.length;
    return (
        held.length === wanted &&
        identity.dnsNames.every(n => held.includes(`DNS:${n}`)) &&
        identity.ipAddresses.every(a => cert.checkIP(a) !== undefined)
    );
}

function readPair(certFile: string, keyFile: string): MadeCertificate {
    const certificatePem = fs.readFileSync(certFile, 'utf8');
    const privateKeyPem = fs.readFileSync(keyFile, 'utf8');
    const cert = new X509Certificate(certificatePem);
    guard(
        cert.checkPrivateKey(createPrivateKey(privateKeyPem)),
        `${keyFile} is not the key of ${certFile}`,
    );
    return { certificatePem, privateKeyPem, fingerprint: fingerprintOf(cert.raw) };
}

function readAuthority(certFile: string, keyFile: string): MadeCertificate {
    let read: MadeCertificate;
    try {
        read = readPair(certFile, keyFile);
    } catch (e) {
        throw new Error(
            `${PRODUCT_NAME}'s certificate in ${path.dirname(certFile)} can't be read (${e instanceof Error ? e.message : String(e)}). Restore it, or remove the folder to make a new one (every device then installs it again).`,
        );
    }
    guard(
        new X509Certificate(read.certificatePem).ca,
        `${certFile} is not a certificate authority`,
    );
    return read;
}

const newFileOf = (file: string) => `${file}.new`;
