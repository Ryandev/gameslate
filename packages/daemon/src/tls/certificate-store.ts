import { X509Certificate, createPrivateKey } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import {
    MAX_VALID_DAYS,
    fingerprintOf,
    makeAuthority,
    signServerCertificate,
    type MadeCertificate,
} from './certificate.js';

/*
 * GameSlate's certificate and the server certificate it signs, kept in GameSlate's settings
 * folder (PAIRING-02, docs/specs/pairing.md). GameSlate's certificate is made once, the first
 * time https is needed, and never remade here: every iPhone and iPad would have to install a new
 * one. The server certificate is remade, with a new key, when the names or the address it must
 * hold change, and 30 days before it ends.
 */

const debug = createDebug('gameslate:tls');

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
const AUTHORITY_PREFIX = 'GameSlate on ';
/** X.520's bound for a common name, which the authority's whole name must fit. */
const MAX_AUTHORITY_NAME_CHARS = 64;

/** What the server certificate must hold: the `.local` names (the https name first) and the
 * PC's addresses. */
export interface ServerIdentity {
    dnsNames: readonly string[];
    ipAddresses: readonly string[];
}

export interface CertificateFiles {
    /** GameSlate's settings folder: the certificates go in its `tls/` folder. */
    configDir: string;
    /** The system's host name, for GameSlate's certificate's name. */
    systemHostname: string;
    /** Milliseconds since the epoch (the wall clock: certificates hold dates). */
    now: () => number;
}

/** `GameSlate on <pc> <date made>` (PAIRING-01): the host name with anything PAIRING-28 refuses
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
     * Loads GameSlate's certificate, or makes it when there is none, and makes sure the server
     * certificate holds `identity` and has more than 30 days left: kept when it does, remade
     * when it doesn't. Throws on a GameSlate's certificate it can't read: remaking it would make
     * every device install it again, so that is never done quietly.
     */
    prepare(identity: ServerIdentity): 'kept' | 'made' {
        const authority = (this.authority ??= this.loadOrMakeAuthority());
        this.authorityRead ??= readName(authority);
        const kept = this.server ?? this.loadServer();
        if (kept !== null && this.serverFits(kept, authority, identity)) {
            this.server = kept;
            return 'kept';
        }
        this.server = signServerCertificate({
            authority,
            dnsNames: identity.dnsNames,
            ipAddresses: identity.ipAddresses,
            validDays: MAX_VALID_DAYS,
            now: this.files.now,
        });
        this.writePair(FILES.serverCert, FILES.serverKey, this.server);
        debug('made a server certificate for %o', identity);
        return 'made';
    }

    /** The server certificate, for the TLS server. Throws before `prepare`. */
    serverCredentials(): ServerCredentials {
        if (this.server === null) throw new Error('the server certificate is not made yet');
        return { key: this.server.privateKeyPem, cert: this.server.certificatePem };
    }

    /** GameSlate's certificate as DER (PAIRING-30), or null before `prepare`. */
    findAuthorityDer(): Buffer | null {
        return this.authorityRead?.der ?? null;
    }

    /** GameSlate's certificate's name, as a device lists it, or null before `prepare`. */
    findAuthorityName(): string | null {
        return this.authorityRead?.name ?? null;
    }

    private loadOrMakeAuthority(): MadeCertificate {
        const certFile = path.join(this.dir, FILES.authorityCert);
        const keyFile = path.join(this.dir, FILES.authorityKey);
        const hasCert = fs.existsSync(certFile);
        if (hasCert !== fs.existsSync(keyFile)) {
            throw new Error(
                `GameSlate's certificate is half there: ${hasCert ? keyFile : certFile} is missing. Restore it, or remove ${this.dir} to make a new one (every device then installs it again).`,
            );
        }
        if (hasCert) return readAuthority(certFile, keyFile);
        const made = makeAuthority({
            name: authorityNameFor(this.files.systemHostname, this.files.now()),
            now: this.files.now,
        });
        this.writePair(FILES.authorityCert, FILES.authorityKey, made);
        console.warn(
            `[gameslate] made GameSlate's certificate; its fingerprint is ${made.fingerprint}`,
        );
        return made;
    }

    /* A server certificate that can't be read is remade: it is GameSlate's own, and a new one
     * costs a device nothing that trusts GameSlate's certificate. */
    private loadServer(): MadeCertificate | null {
        const certFile = path.join(this.dir, FILES.serverCert);
        const keyFile = path.join(this.dir, FILES.serverKey);
        if (!fs.existsSync(certFile) || !fs.existsSync(keyFile)) return null;
        try {
            return readPair(certFile, keyFile);
        } catch (e) {
            debug('remaking the server certificate, the kept one is unreadable: %s', String(e));
            return null;
        }
    }

    private serverFits(
        server: MadeCertificate,
        authority: MadeCertificate,
        identity: ServerIdentity,
    ): boolean {
        const cert = new X509Certificate(server.certificatePem);
        const endsMs = cert.validToDate.getTime();
        if (endsMs - this.files.now() <= REMAKE_BEFORE_END_DAYS * DAY_MS) return false;
        if (!cert.checkIssued(new X509Certificate(authority.certificatePem))) return false;
        return sameNames(cert, identity);
    }

    private writePair(certName: string, keyName: string, made: MadeCertificate): void {
        fs.mkdirSync(this.dir, { recursive: true, mode: FOLDER_MODE });
        writePrivate(path.join(this.dir, keyName), made.privateKeyPem);
        writePrivate(path.join(this.dir, certName), made.certificatePem);
    }
}

/** GameSlate's certificate as DER, and its common name (makeAuthority's name alone). */
function readName(authority: MadeCertificate): { der: Buffer; name: string } {
    const cert = new X509Certificate(authority.certificatePem);
    const name = /^CN=(.*)$/.exec(cert.subject)?.[1];
    if (name === undefined) throw new Error(`GameSlate's certificate has no name: ${cert.subject}`);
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
    if (!cert.checkPrivateKey(createPrivateKey(privateKeyPem))) {
        throw new Error(`${keyFile} is not the key of ${certFile}`);
    }
    return { certificatePem, privateKeyPem, fingerprint: fingerprintOf(cert.raw) };
}

function readAuthority(certFile: string, keyFile: string): MadeCertificate {
    let read: MadeCertificate;
    try {
        read = readPair(certFile, keyFile);
    } catch (e) {
        throw new Error(
            `GameSlate's certificate in ${path.dirname(certFile)} can't be read (${e instanceof Error ? e.message : String(e)}). Restore it, or remove the folder to make a new one (every device then installs it again).`,
        );
    }
    if (!new X509Certificate(read.certificatePem).ca) {
        throw new Error(`${certFile} is not a certificate authority`);
    }
    return read;
}

/* Written to a new file made 0600, then moved over the old: a key is never readable by others,
 * not even for a moment, and an existing file's looser mode is never kept. */
function writePrivate(file: string, text: string): void {
    const fresh = `${file}.new`;
    fs.rmSync(fresh, { force: true });
    fs.writeFileSync(fresh, text, { mode: KEY_MODE, flag: 'wx' });
    fs.renameSync(fresh, file);
}
