import { WebSocketServer } from 'ws';

/*
 * What one device on the Wi-Fi may spend of the live socket (NETWORK-19 to 21): the size of a
 * frame (`MAX_CLIENT_FRAME_BYTES`, checked by ws before a frame is parsed), how
 * fast a screen may send, and how many sockets an address and the daemon hold. A screen's own
 * traffic is a tap now and then (a pin, a spotlight, a trail), so the limits are far above any use.
 */

/*
 * The largest frame a screen may send. Frames are parsed before auth, from any device on the
 * Wi-Fi; ws's default (100 MiB) let one frame grow the daemon by its size. A screen's largest
 * message is a trail of waypoints, tens of KB.
 */
export const MAX_CLIENT_FRAME_BYTES = 1024 * 1024;

/** The server the live sockets are upgraded by: it cuts a frame over the cap as it arrives. */
export const newScreenServer = (): WebSocketServer =>
    new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_FRAME_BYTES });

/** Messages a screen may send in a burst, and per second after it. */
export const MESSAGE_BURST = 50;
export const MESSAGES_PER_SECOND = 25;

/** Open sockets from one address, and in all. A household has a few devices and some tabs. */
export const MAX_SOCKETS_PER_ADDRESS = 20;
export const MAX_SOCKETS_TOTAL = 100;

/** A budget of messages that refills with time: `take` says whether one more may be handled. */
export class MessageBudget {
    private tokens: number;
    private lastMs: number;

    constructor(
        private readonly now: () => number,
        private readonly burst = MESSAGE_BURST,
        private readonly perSecond = MESSAGES_PER_SECOND,
    ) {
        this.tokens = burst;
        this.lastMs = now();
    }

    take(): boolean {
        const nowMs = this.now();
        this.tokens = Math.min(
            this.burst,
            this.tokens + ((nowMs - this.lastMs) / 1000) * this.perSecond,
        );
        this.lastMs = nowMs;
        if (this.tokens < 1) return false;
        this.tokens -= 1;
        return true;
    }
}

export type SocketAdmission = 'ok' | 'address-full' | 'total-full';

/** Counts the open sockets by the address they came from. */
export class SocketCounts {
    private readonly byAddress = new Map<string, number>();
    private total = 0;

    constructor(
        private readonly perAddress = MAX_SOCKETS_PER_ADDRESS,
        private readonly all = MAX_SOCKETS_TOTAL,
    ) {}

    /** Whether one more socket from `address` may open. */
    check(address: string): SocketAdmission {
        if (this.total >= this.all) return 'total-full';
        if ((this.byAddress.get(address) ?? 0) >= this.perAddress) return 'address-full';
        return 'ok';
    }

    /** Counts a socket that opened; the function it returns counts it out, once. */
    open(address: string): () => void {
        this.byAddress.set(address, (this.byAddress.get(address) ?? 0) + 1);
        this.total += 1;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            const left = (this.byAddress.get(address) ?? 1) - 1;
            if (left <= 0) this.byAddress.delete(address);
            else this.byAddress.set(address, left);
            this.total -= 1;
        };
    }
}

/** An address as one device: an IPv4 address reached over IPv6 is the same device. */
export function addressKey(remoteAddress: string | undefined): string {
    if (remoteAddress === undefined) return 'unknown';
    return remoteAddress.startsWith('::ffff:') ? remoteAddress.slice(7) : remoteAddress;
}
