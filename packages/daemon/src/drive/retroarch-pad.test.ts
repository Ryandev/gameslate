import dgram from 'node:dgram';
import { describe, expect, it } from 'vitest';
import { padInput, padMessage, pressPad } from './retroarch-pad.js';

describe("RetroArch's network RetroPad", () => {
    it.each([
        ['pad:START', { kind: 'button', id: 3 }],
        ['pad:b', { kind: 'button', id: 0 }],
        ['pad:A', { kind: 'button', id: 8 }],
        ['pad:LSTICK:1,-0.5', { kind: 'stick', index: 0, x: 1, y: -0.5 }],
        ['pad:rstick:0,1', { kind: 'stick', index: 1, x: 0, y: 1 }],
        ['Return', null],
    ])('reads %s', (key, input) => {
        expect(padInput(key)).toEqual(input);
    });

    it.each([['pad:Z'], ['pad:LSTICK:2,0'], ['pad:LSTICK:1'], ['pad:MSTICK:0,0']])(
        'refuses %s',
        key => {
            expect(() => padInput(key)).toThrow(/isn't a (RetroPad button|stick push)/);
        },
    );

    it("lays out input_remote.c's remote_message: port, device, index, id, state", () => {
        const msg = padMessage(1, 0, 8, 1);
        expect(msg.length).toBe(20);
        expect([0, 4, 8, 12].map(at => msg.readInt32LE(at))).toEqual([0, 1, 0, 8]);
        expect(msg.readInt16LE(16)).toBe(1);
        /* an axis value is a signed 16-bit state */
        expect(padMessage(5, 0, 1, -32767).readInt16LE(16)).toBe(-32767);
    });

    async function received(run: (port: number) => Promise<void>): Promise<number[][]> {
        const server = dgram.createSocket('udp4');
        const got: number[][] = [];
        await new Promise<void>(resolve => server.bind(0, '127.0.0.1', resolve));
        server.on('message', m =>
            got.push([m.readInt32LE(4), m.readInt32LE(8), m.readInt32LE(12), m.readInt16LE(16)]),
        );
        await run(server.address().port);
        await new Promise(resolve => setTimeout(resolve, 50));
        server.close();
        return got;
    }

    it('sends a press, then its release', async () => {
        const got = await received(port => pressPad({ kind: 'button', id: 3 }, 20, port));
        expect(got).toEqual([
            [1, 0, 3, 1],
            [1, 0, 3, 0],
        ]);
    });

    it('pushes a stick on both axes (device 5), then recentres it', async () => {
        const got = await received(port =>
            pressPad({ kind: 'stick', index: 0, x: 1, y: -1 }, 20, port),
        );
        expect(got).toEqual([
            [5, 0, 0, 32767],
            [5, 0, 1, -32767],
            [5, 0, 0, 0],
            [5, 0, 1, 0],
        ]);
    });
});
