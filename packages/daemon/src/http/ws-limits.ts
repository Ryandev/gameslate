import { WebSocketServer } from 'ws';
import { monotonicMs } from '@gameslate/sources';
import type { Asker } from '../pairing/pairing.js';

/*
 * What one device on the Wi-Fi may spend of the live socket (NETWORK-19 to 21, 24): the size of a
 * frame (`MAX_CLIENT_FRAME_BYTES`, checked by ws before a frame is parsed), how fast a screen may
 * send, how many sockets an address, the unpaired devices and the daemon hold, and how much the
 * daemon queues for a screen that doesn't read (`MAX_BUFFERED_BYTES`). A screen's own traffic is a
 * tap now and then (a pin, a spotlight, a trail), so the limits are far above any use. The queue's
 * cut is per screen: the most the daemon holds for screens is that times the sockets it allows.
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

/** Open sockets from one address, from devices that are neither the PC nor paired, and in all. A
 * household has a few devices and some tabs. The unpaired share is smaller than the whole, so
 * strangers on the Wi-Fi can't hold the places the PC's own page and paired devices need. */
export const MAX_SOCKETS_PER_ADDRESS = 20;
export const MAX_UNPAIRED_SOCKETS = 60;
export const MAX_SOCKETS_TOTAL = 100;

/** Queued bytes past which a screen that doesn't read is cut off (NETWORK-24). Far above a whole
 * state (at most `stateJsonChars`, 512 KiB) and a position frame's 32 KiB drop line. */
export const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

/** How long a screen may stay over that line before it is cut off: a welcome bigger than the line
 * is over it as it is sent, and drains in moments on a screen that reads. */
export const OVER_THE_LINE_GRACE_MS = 5_000;

/** A screen over the line that has drained this much since the last check, checks at least
 * `PROGRESS_CHECK_MS` apart, is reading: its grace starts again (NETWORK-42). 64 KiB a second is
 * 0.5 Mbit/s, far under any reading phone and far over a trickle. */
export const PROGRESS_BYTES = 64 * 1024;
export const PROGRESS_CHECK_MS = 1_000;

/** The most a screen may stay over the line, however it drains: it is cut off then (NETWORK-43). */
export const OVER_THE_LINE_LIMIT_MS = 30_000;

/** What is known of a screen over the line: when it was first seen over (the overall limit runs
 * from it), when its grace runs from (progress restarts it), and its queue at the last check. */
export interface OverTheLine {
    firstMs: number;
    graceFromMs: number;
    checkedAtMs: number;
    checkedBytes: number;
}

export const startOverTheLine = (nowMs: number, queuedBytes: number): OverTheLine => ({
    firstMs: nowMs,
    graceFromMs: nowMs,
    checkedAtMs: nowMs,
    checkedBytes: queuedBytes,
});

/** Whether a screen seen over the line again, with `queuedBytes` unread, is cut off now: its grace
 * is spent without progress (NETWORK-24, 42), or it has been over for the overall limit (NETWORK-43). */
export function isCutOff(state: OverTheLine, queuedBytes: number, nowMs: number): boolean {
    if (nowMs - state.checkedAtMs >= PROGRESS_CHECK_MS) {
        if (state.checkedBytes - queuedBytes >= PROGRESS_BYTES) state.graceFromMs = nowMs;
        state.checkedAtMs = nowMs;
        state.checkedBytes = queuedBytes;
    }
    return (
        nowMs - state.graceFromMs >= OVER_THE_LINE_GRACE_MS ||
        nowMs - state.firstMs >= OVER_THE_LINE_LIMIT_MS
    );
}

/** A screen that was skipped while over the line is welcomed again only once its queue is down to
 * this (NETWORK-26): a welcome sent while it is just under the line puts it back over. */
export const CAUGHT_UP_BYTES = 64 * 1024;

/** The most often a refused screen is said in the log. */
export const REFUSAL_NOTICE_EVERY_MS = 60_000;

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

export type SocketAdmission = 'ok' | 'address-full' | 'unpaired-full' | 'total-full';

export interface SocketLimits {
    perAddress: number;
    unpaired: number;
    total: number;
}

export const SOCKET_LIMITS: SocketLimits = {
    perAddress: MAX_SOCKETS_PER_ADDRESS,
    unpaired: MAX_UNPAIRED_SOCKETS,
    total: MAX_SOCKETS_TOTAL,
};

/** Where a refusal is said, and the clock it is rate-limited on. */
export interface RefusalLog {
    warn: (line: string) => void;
    now: () => number;
}

const REFUSED_SAYS: Record<Exclude<SocketAdmission, 'ok'>, string> = {
    'address-full': 'one device holds too many open screens',
    'unpaired-full': 'too many unpaired devices hold open screens',
    'total-full': 'the daemon holds too many open screens',
};

/** Counts the open sockets by the address they came from, and by who opened them. */
export class SocketCounts {
    /* by address and kind together: a proxy on the PC makes every unpaired device 127.0.0.1, which
     * must not use up the PC's own page's places */
    private readonly byAddress = new Map<string, number>();
    private unpaired = 0;
    private total = 0;
    private lastNoticeMs: number | null = null;

    constructor(
        private readonly limits: SocketLimits = SOCKET_LIMITS,
        private readonly refusals: RefusalLog = {
            warn: line => console.warn(line),
            now: monotonicMs,
        },
    ) {}

    /** Whether one more socket from `address`, opened by `kind`, may open. */
    check(address: string, kind: Asker['kind']): SocketAdmission {
        if (this.total >= this.limits.total) return 'total-full';
        if (kind === 'unpaired' && this.unpaired >= this.limits.unpaired) return 'unpaired-full';
        if ((this.byAddress.get(`${kind} ${address}`) ?? 0) >= this.limits.perAddress)
            return 'address-full';
        return 'ok';
    }

    /** Counts a socket that opened; the function it returns counts it out, once. */
    open(address: string, kind: Asker['kind']): () => void {
        const key = `${kind} ${address}`;
        this.byAddress.set(key, (this.byAddress.get(key) ?? 0) + 1);
        if (kind === 'unpaired') this.unpaired += 1;
        this.total += 1;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            const left = (this.byAddress.get(key) ?? 1) - 1;
            if (left <= 0) this.byAddress.delete(key);
            else this.byAddress.set(key, left);
            if (kind === 'unpaired') this.unpaired -= 1;
            this.total -= 1;
        };
    }

    /**
     * Says in the log that a screen was refused, at most once a minute: the page shows a refused
     * screen as "PC offline", so the log is the only place that says why (NETWORK-21).
     */
    noteRefused(admission: Exclude<SocketAdmission, 'ok'>): void {
        const nowMs = this.refusals.now();
        if (this.lastNoticeMs !== null && nowMs - this.lastNoticeMs < REFUSAL_NOTICE_EVERY_MS)
            return;
        this.lastNoticeMs = nowMs;
        this.refusals.warn(`[gameslate] a screen was refused: ${REFUSED_SAYS[admission]}`);
    }
}

/** An address as one device: an IPv4 address reached over IPv6 is the same device. */
export function addressKey(remoteAddress: string | undefined): string {
    if (remoteAddress === undefined) return 'unknown';
    return remoteAddress.startsWith('::ffff:') ? remoteAddress.slice(7) : remoteAddress;
}
