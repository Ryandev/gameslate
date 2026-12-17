import dgram from 'node:dgram';
import os from 'node:os';

type Nets = Readonly<
    Record<
        string,
        ReadonlyArray<{ address: string; family: string; internal: boolean }> | undefined
    >
>;

/* Windows names its virtual and tunnel adapters, which a phone on the Wi-Fi can't reach: Hyper-V
 * and WSL (vEthernet), VirtualBox, VMware, VPNs */
const WINDOWS_VIRTUAL =
    /^(vEthernet|VirtualBox|VMware|Hyper-V|Tailscale|ZeroTier|WireGuard|NordLynx|OpenVPN|Loopback|Bluetooth)/i;

/** The address a phone on the same network opens: the first outside address of a real adapter;
 * on Windows not a virtual or VPN adapter's, nor a link-local 169.254 one (WINDOWS-13). */
export function primaryLanIp(nets: Nets, platform: NodeJS.Platform): string | null {
    for (const [name, addrs] of Object.entries(nets)) {
        if (
            !addrs ||
            name === 'lo' ||
            name.startsWith('docker') ||
            name.startsWith('podman') ||
            name.startsWith('tailscale') ||
            (platform === 'win32' && WINDOWS_VIRTUAL.test(name))
        ) {
            continue;
        }
        for (const addr of addrs) {
            if (addr.family !== 'IPv4' || addr.internal) continue;
            if (platform === 'win32' && addr.address.startsWith('169.254.')) continue;
            return addr.address;
        }
    }
    return null;
}

export function getPrimaryLanIp(): string | null {
    return primaryLanIp(os.networkInterfaces(), process.platform);
}

const MDNS_GROUP = '224.0.0.251';
const MDNS_PORT = 5353;
const ANSWER_TTL_S = 120;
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

/**
 * The authoritative A record for targetName, if this query packet asks for it (A or ANY). The IP is
 * looked up only then: the LAN carries a constant stream of other mDNS traffic.
 */
export function mdnsAnswerFor(
    msg: Buffer,
    targetName: string,
    getIp: () => string | null,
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
        const header = Buffer.alloc(12);
        header.writeUInt16BE(0x8400, 2); // QR=1, AA=1
        header.writeUInt16BE(1, 6); // ANCOUNT=1
        const rr = Buffer.alloc(10);
        rr.writeUInt16BE(QTYPE_A, 0);
        rr.writeUInt16BE(0x8001, 2); // CLASS IN + cache-flush
        rr.writeUInt32BE(ANSWER_TTL_S, 4);
        rr.writeUInt16BE(4, 8); // RDLENGTH
        return Buffer.concat([header, encodeName(targetName), rr, Buffer.from(octets)]);
    }
    return null;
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
    sock.on('message', msg => {
        const answer = mdnsAnswerFor(msg, targetName, getIp);
        if (!answer) return;
        try {
            sock.send(answer, MDNS_PORT, MDNS_GROUP);
        } catch {
            /* Socket closing; the next query gets an answer. */
        }
    });
    try {
        sock.bind(MDNS_PORT, () => {
            try {
                sock.addMembership(MDNS_GROUP);
            } catch (e) {
                console.warn(
                    `[gameslate] mDNS off (${e instanceof Error ? e.message : String(e)}); use the LAN URL.`,
                );
            }
        });
    } catch {
        /* Port 5353 taken (e.g. avahi): the LAN URL still works. */
    }
    return () => {
        try {
            sock.close();
        } catch {
            /* Never bound, or already closed. */
        }
    };
}

export interface ScreenUrls {
    mdnsUrl: string;
    lanUrl: string | null;
}

/** The links a phone opens: by the mDNS name, and by the LAN IP when there is one. Plain links:
 * there is no pairing token to carry (access.ts). */
export function screenUrls(mdnsFqdn: string, port: number, ip: string | null): ScreenUrls {
    return {
        mdnsUrl: `http://${mdnsFqdn}:${port}/`,
        lanUrl: ip ? `http://${ip}:${port}/` : null,
    };
}
