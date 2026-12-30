import {
    diffGameState,
    guard,
    type GameState,
    type PackViews,
    type ServerWsMessage,
} from '@mabelguide/sdk';
import { engineBridge } from './engineBridge.js';
import type { LiveTransport, LiveTransportFactory } from '../session/liveSocket.js';
import { TRANSPORT_OPEN } from '../session/liveSocket.js';
import type { LiveRun } from './liveRunner.js';
import type { DemoLine } from './demoLine.js';

const HEARTBEAT_MS = 2000;
export const LIVE_POLL_MS = 250;
const CLOSED = 3;

type StateMessage = Extract<ServerWsMessage, { type: 'state:full' }>;
type ViewsMessage = Extract<ServerWsMessage, { type: 'pack:views' }>;

/**
 * The live line of a page with an engine: the recorded opening (what the PC said on connecting),
 * then the plugin's own reading of the running engine, a few times a second, as the daemon would
 * send it. Until the engine and the plugin are up, the recording stays on screen; `getRun` is
 * asked each tick and may return null (not yet).
 */
class LiveEngineTransport implements LiveTransport {
    readyState: number = TRANSPORT_OPEN;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    private timers: number[] = [];
    private pollTimer: number | null = null;
    private seq: number;
    private lastViews = '';
    /** the last state sent: later readings go out as what changed since, as the daemon does */
    private sent: GameState | null = null;
    private readings = 0;
    private unsubscribe: (() => void) | null = null;

    private readonly template: StateMessage;
    private readonly viewsTemplate: ViewsMessage | undefined;

    constructor(
        private readonly messages: readonly ServerWsMessage[],
        templates: { state: StateMessage; views: ViewsMessage | undefined },
        private readonly getRun: () => LiveRun | null,
        private readonly line: DemoLine | undefined,
    ) {
        /* SHELL-28: whether the run has reached play is the engine's to say, frame by frame (the
         * app counts it from the first in-stage state it sees); a snapshot recorded from a daemon
         * carries that daemon's verdict, which would hold for every frame */
        const { played: _recordedVerdict, ...state } = templates.state;
        this.template = state;
        this.viewsTemplate = templates.views;
        this.seq = messages.reduce((top, m) => ('seq' in m ? Math.max(top, m.seq) : top), 0);
        queueMicrotask(() => this.start());
    }

    private deliver(m: unknown): void {
        if (this.readyState === TRANSPORT_OPEN) {
            this.onmessage?.({ data: JSON.stringify(m) });
        }
    }

    private start(): void {
        /* closed before it began (a StrictMode double mount): no timers to leave running */
        if (this.readyState !== TRANSPORT_OPEN) return;
        for (const m of this.messages) this.deliver(m);
        this.unsubscribe = this.line?.subscribe(m => this.deliver(m)) ?? null;
        this.timers.push(
            window.setInterval(
                () =>
                    this.deliver({
                        type: 'heartbeat',
                        sessionId: this.template.sessionId,
                        seq: this.seq,
                        timestamp: Date.now(),
                    }),
                HEARTBEAT_MS,
            ),
        );
        this.pollTimer = window.setInterval(() => this.tick(), LIVE_POLL_MS);
    }

    private tick(): void {
        const run = this.getRun();
        if (!run) return;
        let reading: ReturnType<LiveRun['poll']>;
        try {
            reading = run.poll();
        } catch (e) {
            /* Reported: a plugin that threw out of its reading is said on the page, and asked no more */
            this.stop();
            engineBridge.setStatus({
                state: 'failed',
                message: e instanceof Error ? e.message : String(e),
            });
            return;
        }
        const problem = run.takeProblem();
        if (problem !== null) {
            engineBridge.setStatus({ state: 'failed', message: problem });
        }
        if (!reading) return;
        if (problem === null) {
            this.readings += 1;
            const at = reading.state.position;
            engineBridge.setStatus({
                state: 'running',
                readings: this.readings,
                last: {
                    phase: reading.state.phase,
                    locationId: reading.state.locationId,
                    x: at?.x ?? null,
                    y: at?.y ?? null,
                    heading: at?.headingDeg ?? null,
                },
            });
        }
        this.sendState(reading.state);
        if (reading.views) this.sendViews(reading.views);
    }

    /* the first reading, and one in another place, as a whole state; the rest as a patch of what
     * changed (nothing when nothing did), so the app's trail grows and a still game costs nothing */
    private sendState(state: GameState): void {
        const before = this.sent;
        if (before === null || before.locationId !== state.locationId) {
            this.seq += 1;
            this.deliver({ ...this.template, seq: this.seq, timestamp: Date.now(), state });
            this.sent = state;
            if (state.locationId) this.line?.enter(state.locationId);
            return;
        }
        const { patch, removed, discrete, live } = diffGameState(before, state);
        if (!discrete && !live) return;
        const baseSeq = this.seq;
        this.seq += 1;
        this.deliver({
            type: 'state:patch',
            sessionId: this.template.sessionId,
            seq: this.seq,
            baseSeq,
            timestamp: Date.now(),
            gameId: this.template.gameId,
            patch,
            ...(removed.length > 0 ? { removed } : {}),
        });
        this.sent = state;
    }

    private sendViews(views: PackViews): void {
        const message = { type: 'pack:views', gameId: this.template.gameId, views };
        const encoded = JSON.stringify({ ...this.viewsTemplate, ...message });
        if (encoded === this.lastViews) return;
        this.lastViews = encoded;
        this.deliver(JSON.parse(encoded));
    }

    send(): void {}

    /* no more readings; the heartbeat goes on, or the app would take the line for dead and reopen it */
    private stop(): void {
        if (this.pollTimer !== null) clearInterval(this.pollTimer);
        this.pollTimer = null;
    }

    close(): void {
        this.stop();
        this.unsubscribe?.();
        for (const t of this.timers) clearInterval(t);
        this.readyState = CLOSED;
        this.onclose?.();
    }
}

export function liveEngineTransport(
    messages: readonly ServerWsMessage[],
    getRun: () => LiveRun | null,
    line?: DemoLine,
): LiveTransportFactory {
    const template = messages.find((m): m is StateMessage => m.type === 'state:full');
    guard(template, 'the demo snapshot has no state to base the live line on');
    const viewsTemplate = messages.find((m): m is ViewsMessage => m.type === 'pack:views');
    return () =>
        new LiveEngineTransport(messages, { state: template, views: viewsTemplate }, getRun, line);
}
