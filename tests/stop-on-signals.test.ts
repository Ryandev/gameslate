import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES, stopOnSignals } from '../tools/stop-on-signals.mjs';

/* what a tool does when it is killed, with a made-up target and no real signal (DEMO-89) */
function tool() {
    const target = new EventEmitter();
    const exits: number[] = [];
    const signals = stopOnSignals({
        target,
        exit: code => void exits.push(code),
        say: () => {},
    });
    return { target, exits, signals };
}
const later = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms));

describe('stopOnSignals, as the tools use it', () => {
    it('DEMO-89: a stop registered once the tool is stopping runs at once, and the exit waits for it', async () => {
        const { target, exits, signals } = tool();
        const events: string[] = [];
        signals.add(async () => {
            events.push('first stop');
            await later(20);
            /* a daemon that was being started when the signal came */
            signals.add(async () => {
                events.push('late stop begins');
                await later(40);
                events.push('late stop ends');
            });
            events.push('late stop added');
        });
        target.emit('SIGTERM');
        await later(200);
        expect(events).toEqual([
            'first stop',
            'late stop begins',
            'late stop added',
            'late stop ends',
        ]);
        expect(exits).toEqual([EXIT_CODES.SIGTERM]);
    });

    it("DEMO-89: a second signal kills what the first did not stop, by each stop's own force, and ends at once", async () => {
        const { target, exits, signals } = tool();
        const killed: string[] = [];
        signals.add(
            async () => {
                await later(5000);
            },
            () => void killed.push('hung daemon'),
        );
        signals.add(
            async () => {
                await later(5000);
            },
            () => void killed.push('later hung daemon'),
        );
        target.emit('SIGINT');
        await later(20);
        expect(exits).toEqual([]);
        target.emit('SIGTERM');
        expect(killed).toEqual(['later hung daemon', 'hung daemon']);
        expect(exits).toEqual([EXIT_CODES.SIGINT]);
        target.emit('SIGHUP');
        expect(exits).toEqual([EXIT_CODES.SIGINT]);
    });

    it('DEMO-92: what is given to first() runs the moment the signal is heard, before any stop', async () => {
        const { target, signals } = tool();
        const events: string[] = [];
        signals.add(() => void events.push('stop'));
        signals.first(() => void events.push('first'));
        target.emit('SIGTERM');
        await later();
        expect(events).toEqual(['first', 'stop']);
    });
});
