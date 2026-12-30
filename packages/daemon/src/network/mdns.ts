import dgram from 'node:dgram';
import os from 'node:os';
import createDebug from 'debug';
import { currentOs, type DefaultRoute, type OsNetwork } from '@gameslate/sources';

const debug = createDebug('gameslate:network');

type Nets = Readonly<
    Record<
        string,
        ReadonlyArray<{ address: string; family: string; internal: boolean }> | undefined
    >
>;

/** The address a phone on the same network opens: an outside IPv4 address of an adapter the OS says
 * a phone can reach (`Os.network`). Of several, the one this PC reaches its router through
 * (`routes`, best first; OSNET-07), else the first. */
export function primaryLanIp(
    nets: Nets,
    network: Pick<OsNetwork, 'isLanAddress'>,
    routes: readonly DefaultRoute[] = [],
): string | null {
    const reachable = Object.entries(nets).flatMap(([adapter, addrs]) =>
        (addrs ?? [])
            .filter(a => a.family === 'IPv4' && !a.internal)
            .filter(a => network.isLanAddress(adapter, a.address))
            .map(a => ({ adapter, address: a.address })),
    );
    for (const route of routes) {
        const held = reachable.find(r =>
            route.by === 'adapter' ? r.adapter === route.name : r.address === route.address,
        );
        if (held !== undefined) return held.address;
    }
    return reachable[0]?.address ?? null;
}

/* the default routes as last read: mDNS answers a query at once, and must name the same address the
 * QR code does */
let lastRoutes: readonly DefaultRoute[] = [];

/** The PC's address by the routes last read. */
export function getPrimaryLanIp(): string | null {
    return primaryLanIp(os.networkInterfaces(), currentOs().network, lastRoutes);
}

/** The PC's address by its routes now. */
export async function findPrimaryLanIp(): Promise<string | null> {
    try {
        lastRoutes = await currentOs().network.defaultRoutes();
    } catch (e) {
        /* Recovered: the routes last read stand, and with none the first adapter's address is given, as
         * it was before routes were read */
        debug('the default routes: %s', e instanceof Error ? e.message : String(e));
    }
    return getPrimaryLanIp();
}

const MDNS_GROUP = '224.0.0.251';
const MDNS_PORT = 5353;
const ANSWER_TTL_S = 120;
/* RFC 6762 §6.7: a one-shot (legacy) answer's TTL is at most 10 s */
const LEGACY_TTL_S = 10;
const QTYPE_A = 1;
const QTYPE_ANY = 255;
/* Bounds a malicious compression-pointer loop. */
const MAX_NAME_LABELS = 32;

/** A DNS name at `start` (following compression pointers), and where the record continues. */
export function decodeQName(
    buf: Buffer,
    start: number,
): { name: string; nextOffset: number } | null {
    const labels: string[] = [];
    let offset = start;
    let endOffset: number | null = null;
    for (let guard = 0; guard < MAX_NAME_LABELS; guard++) {
        const len = buf[offset];
        if (len === undefined) return null;
        if (len === 0) {
            return { name: labels.join('.').toLowerCase(), nextOffset: endOffset ?? offset + 1 };
        }
        if ((len & 0xc0) === 0xc0) {
            const low = buf[offset + 1];
            if (low === undefined) return null;
            endOffset ??= offset + 2;
            offset = ((len & 0x3f) << 8) | low;
            continue;
        }
        if (offset + 1 + len > buf.length) return null;
        labels.push(buf.toString('utf8', offset + 1, offset + 1 + len));
        offset += 1 + len;
    }
    /* Too many labels: the original returned what it had read so far. */
    return { name: labels.join('.').toLowerCase(), nextOffset: endOffset ?? start };
}

function encodeName(name: string): Buffer {
    const labels = name
        .split('.')
        .filter(Boolean)
        .map(p => {
            const b = Buffer.from(p, 'utf8');
            return Buffer.concat([Buffer.from([b.length]), b]);
        });
    return Buffer.concat([...labels, Buffer.from([0])]);
}

/* The answer's bytes. `legacyId`: a one-shot query's ID, echoed with its question, no cache-flush
 * bit and a 10 s TTL (RFC 6762 6.7); null for a multicast answer. */
function encodeAnswer(targetName: string, octets: number[], legacyId: number | null): Buffer {
    const legacy = legacyId !== null;
    const header = Buffer.alloc(12);
    header.writeUInt16BE(legacyId ?? 0, 0);
    header.writeUInt16BE(0x8400, 2); // QR=1, AA=1
    header.writeUInt16BE(legacy ? 1 : 0, 4); // QDCOUNT: a legacy answer repeats the question
    header.writeUInt16BE(1, 6); // ANCOUNT=1
    const question = Buffer.alloc(4);
    question.writeUInt16BE(QTYPE_A, 0);
    question.writeUInt16BE(1, 2); // CLASS IN
    const rr = Buffer.alloc(10);
    rr.writeUInt16BE(QTYPE_A, 0);
    rr.writeUInt16BE(legacy ? 0x0001 : 0x8001, 2); // CLASS IN, + cache-flush when multicast
    rr.writeUInt32BE(legacy ? LEGACY_TTL_S : ANSWER_TTL_S, 4);
    rr.writeUInt16BE(4, 8); // RDLENGTH
    const name = encodeName(targetName);
    return Buffer.concat([
        header,
        ...(legacy ? [name, question] : []),
        name,
        rr,
        Buffer.from(octets),
    ]);
}

/**
 * The authoritative A record for targetName, if this query packet asks for it (A or ANY). The IP is
 * looked up only then: the LAN carries a constant stream of other mDNS traffic.
 *
 * `legacy`: the query came from a port other than 5353, a one-shot query (Android's resolver asks
 * so, NETWORK-16). Its answer goes back to that address and port as plain DNS (RFC 6762 §6.7):
 * the query's ID, its question repeated, no cache-flush bit and a TTL of 10 s.
 */
export function mdnsAnswerFor(
    msg: Buffer,
    targetName: string,
    getIp: () => string | null,
    legacy = false,
): Buffer | null {
    if (msg.length < 12) return null;
    if ((msg.readUInt16BE(2) & 0x8000) !== 0) return null; // a response, not a query
    let offset = 12;
    for (let i = 0; i < msg.readUInt16BE(4); i++) {
        const decoded = decodeQName(msg, offset);
        if (!decoded || decoded.nextOffset + 4 > msg.length) return null;
        const qtype = msg.readUInt16BE(decoded.nextOffset);
        offset = decoded.nextOffset + 4;
        if (decoded.name !== targetName || (qtype !== QTYPE_A && qtype !== QTYPE_ANY)) continue;
        const octets = (getIp() ?? '').split('.').map(Number);
        if (octets.length !== 4 || octets.some(n => !Number.isInteger(n))) return null;
        return encodeAnswer(targetName, octets, legacy ? msg.readUInt16BE(0) : null);
    }
    return null;
}

/** Where an answer to a query from `from` goes: the mDNS group, or straight back to a one-shot
 * query's own port (RFC 6762 §6.7, NETWORK-16). */
export function mdnsReplyTo(from: { address: string; port: number }): {
    legacy: boolean;
    address: string;
    port: number;
} {
    return from.port === MDNS_PORT
        ? { legacy: false, address: MDNS_GROUP, port: MDNS_PORT }
        : { legacy: true, address: from.address, port: from.port };
}

/**
 * Minimal zero-dependency mDNS responder answering IPv4 `A` queries
 * for `gameslate-<hostname>.local` on UDP 224.0.0.251:5353 (C2).
 */
export function startMdnsResponder(fqdn: string, getIp: () => string | null): () => void {
    const targetName = fqdn.toLowerCase().replace(/\.$/, '');
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('error', () => {
        /* Non-fatal if port 5353 is restricted or unavailable: the LAN URL still works. */
    });
    sock.on('message', (msg, from) => {
        const to = mdnsReplyTo(from);
        const answer = mdnsAnswerFor(msg, targetName, getIp, to.legacy);
        if (!answer) return;
        try {
            sock.send(answer, to.port, to.address);
        } catch {
            /* Recovered: socket closing; the next query gets an answer. */
        }
    });
    try {
        sock.bind(MDNS_PORT, () => {
            try {
                sock.addMembership(MDNS_GROUP);
            } catch (e) {
                /* Recovered: no multicast membership means mDNS is off, said in the log; the LAN
                 * URL still works */
                console.warn(
                    `[gameslate] mDNS off (${e instanceof Error ? e.message : String(e)}); use the LAN URL.`,
                );
            }
        });
    } catch {
        /* Recovered: port 5353 taken (e.g. avahi): the LAN URL still works. */
    }
    return () => {
        try {
            sock.close();
        } catch {
            /* Recovered: never bound, or already closed. */
        }
    };
}
