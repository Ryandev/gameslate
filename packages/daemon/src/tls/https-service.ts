import type https from 'node:https';
import type { SecureContextOptions } from 'node:tls';
import createDebug from 'debug';
import type { AuthorityCheck } from '@gameslate/sdk';
import type { CertificateStore, ServerCredentials, ServerIdentity } from './certificate-store.js';
import type { CertificateReset } from './certificate-reset.js';
import { makeHttpsServer, SERVER_LIMITS, type ServerLimits } from '../network/request-limits.js';
import { serverIdentity } from './https-name.js';
import type { HttpsFacts } from './landing-routes.js';

/*
 * https on GameSlate's port while other devices may connect (PAIRING-01). The server never
 * listens itself: the listeners hand it the connections whose first byte is a TLS handshake
 * (listeners.ts). Its certificate is checked every minute and remade when the PC's name or
 * address changes, or 30 days before it ends (PAIRING-02).
 */

const debug = createDebug('gameslate:tls');

/** How often the names, the address and the server certificate's end are checked. */
export const CHECK_EVERY_MS = 60_000;

/**
 * TLS 1.2 or later, and on 1.2 only ECDHE key exchange (PAIRING-01): a recorded session can't
 * be read later with the server's key. The server certificate is RSA, so ECDHE-RSA; TLS 1.3's
 * suites are all forward secret, and are named here so this list never turns them off.
 */
export const TLS_SETTINGS = {
    minVersion: 'TLSv1.2',
    ciphers: [
        'TLS_AES_128_GCM_SHA256',
        'TLS_AES_256_GCM_SHA384',
        'TLS_CHACHA20_POLY1305_SHA256',
        'ECDHE-RSA-AES128-GCM-SHA256',
        'ECDHE-RSA-AES256-GCM-SHA384',
        'ECDHE-RSA-CHACHA20-POLY1305',
    ].join(':'),
    honorCipherOrder: true,
} satisfies SecureContextOptions;

/** What the PC is called and where, now: the https name (https-name.ts) and its address. */
export interface PcNames {
    httpsName: string;
    ip: string | null;
}

export interface HttpsServiceOptions {
    store: CertificateStore;
    /** GameSlate's own mDNS name (`gameslate-<pc>.local`), always in the certificate */
    mdnsFqdn: string;
    /** the PC's names and address as they are now */
    names: () => Promise<PcNames>;
    /** gives the https server the daemon's request and upgrade handlers */
    setup: (server: https.Server) => void;
    log: (line: string) => void;
    /** the slow-client limits (NETWORK-18): the daemon's own; a test's are shorter */
    limits?: ServerLimits;
}

export class HttpsService {
    private server: https.Server | null = null;
    private timer: NodeJS.Timeout | null = null;
    private current: PcNames | null = null;
    private identity: ServerIdentity | null = null;
    /* the last minute check failed: said by Share and `gameslate status` until one succeeds
     * (PAIRING-39) */
    private failedCheck = false;

    constructor(private readonly opts: HttpsServiceOptions) {}

    /** The https server, or null before `start`. */
    get secureServer(): https.Server | null {
        return this.server;
    }

    /** The one https name (PAIRING-05), or null before `start`. */
    get httpsName(): string | null {
        return this.current?.httpsName ?? null;
    }

    /** The PC's address as the server certificate holds it (a home network's), or null: none,
     * or before `start` (PAIRING-36). */
    get address(): string | null {
        return this.identity?.ipAddresses[0] ?? null;
    }

    /** What the routes need (tls/landing-routes.ts): the https name and GameSlate's
     * certificate, each null before `start`; `hostname` names the certificate's file. */
    facts(hostname: string): HttpsFacts {
        return { httpsName: this.httpsName, authority: this.findAuthority(), hostname };
    }

    /** Whether the last minute check failed, so the name and certificate in use were kept
     * (PAIRING-39); false once one succeeds, and after `stop`. */
    get checkFailed(): boolean {
        return this.failedCheck;
    }

    /** GameSlate's certificate's fingerprint and end date, to compare with a device's
     * (PAIRING-20), or null before `start`. */
    findAuthorityCheck(): AuthorityCheck | null {
        const check = this.opts.store.findAuthorityCheck();
        if (check === null) return null;
        return {
            fingerprint: check.fingerprint,
            validUntil: check.validUntil,
            endsEarly: check.endsEarly,
        };
    }

    /**
     * `gameslate certificate reset` (PAIRING-35): a new GameSlate's certificate, and a new
     * server certificate for the names in use, which the running server hands every new
     * connection from now on, with no restart. A connection already open keeps the old one
     * until it closes. The new certificate as a device lists and checks it, and what it
     * replaced. Throws the store's refusals (certificate-store.ts), and says when the new one
     * is made but not served.
     */
    resetCertificate(): Omit<CertificateReset, 'landing'> {
        const reset = this.opts.store.resetAuthority(this.identity);
        const { name, fingerprint } = reset.made;
        this.opts.log(
            `[gameslate] made a new GameSlate's certificate, ${name}; its fingerprint is ${fingerprint}`,
        );
        try {
            if (this.server !== null)
                this.server.setSecureContext({
                    ...TLS_SETTINGS,
                    ...this.opts.store.serverCredentials(),
                });
        } catch (e) {
            throw new Error(
                `GameSlate made its new certificate, but the running GameSlate couldn't serve it (${e instanceof Error ? e.message : String(e)}). Restart GameSlate.`,
            );
        }
        return reset;
    }

    /** GameSlate's certificate as DER with its name (PAIRING-30), or null before `start`. */
    findAuthority(): { der: Buffer; name: string } | null {
        const der = this.opts.store.findAuthorityDer();
        const name = this.opts.store.findAuthorityName();
        return der === null || name === null ? null : { der, name };
    }

    /** Makes or loads the certificates, makes the server, and checks every minute after. Throws
     * when the certificates can't be made: the network then stays shut (network-access.ts). */
    async start(): Promise<void> {
        await this.refresh();
        if (this.timer !== null) return;
        const checks: NodeJS.Timeout = setInterval(() => {
            this.refresh().catch((e: unknown) => {
                /* the certificate in use stays: it still serves the names it holds. A check
                 * that ends after `stop` (or after a later `start`) says nothing: it isn't
                 * the checks running now */
                if (this.timer === checks) this.failedCheck = true;
                this.opts.log(
                    `[gameslate] couldn't check the https certificate: ${e instanceof Error ? e.message : String(e)}`,
                );
            });
        }, CHECK_EVERY_MS);
        checks.unref();
        this.timer = checks;
    }

    /** Stops the minute checks; the server stays for connections already open. */
    stop(): void {
        if (this.timer !== null) clearInterval(this.timer);
        this.timer = null;
        this.failedCheck = false;
    }

    /** Reads the names and address, and remakes the server certificate when they changed or it
     * is near its end. */
    async refresh(): Promise<void> {
        const names = await this.opts.names();
        const identity = serverIdentity(names.httpsName, this.opts.mdnsFqdn, names.ip);
        const outcome = this.opts.store.prepare(identity);
        this.current = names;
        this.identity = identity;
        this.failedCheck = false;
        const credentials = this.opts.store.serverCredentials();
        if (this.server === null) {
            this.server = makeServer(credentials, this.opts.limits ?? SERVER_LIMITS);
            this.opts.setup(this.server);
        } else if (outcome === 'made') {
            this.server.setSecureContext({ ...TLS_SETTINGS, ...credentials });
            this.opts.log(
                `[gameslate] made a new https certificate for ${names.httpsName}${names.ip === null ? '' : ` and ${names.ip}`}`,
            );
        }
        debug('https certificate %s for %o', outcome, names);
    }
}

/* never listens itself: the listeners hand it connections (makeHttpsServer says it does) */
function makeServer(credentials: ServerCredentials, limits: ServerLimits): https.Server {
    const server = makeHttpsServer({ ...TLS_SETTINGS, ...credentials }, limits);
    /* a failed handshake (an old TLS version, a device that doesn't trust the certificate) is
     * the client's: it closes that one socket */
    server.on('tlsClientError', (e, socket) => {
        debug('a TLS handshake failed: %s', e.message);
        socket.destroy();
    });
    return server;
}
