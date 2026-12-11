import dgram from 'node:dgram';
import { describe, expect, it } from 'vitest';
import { retroArchCommand } from './retroarch-command.js';

describe("RetroArch's network commands", () => {
    it('sends a command and waits for its answer', async () => {
        const server = dgram.createSocket('udp4');
        await new Promise<void>(resolve => server.bind(0, '127.0.0.1', resolve));
        server.on('message', (m, from) =>
            server.send(`${m.toString()} 1.22.2\n`, from.port, from.address),
        );
        try {
            const port = server.address().port;
            expect(await retroArchCommand('VERSION', { port, expectReply: true })).toBe(
                'VERSION 1.22.2',
            );
            expect(await retroArchCommand('PAUSE_TOGGLE', { port })).toBeNull();
            await expect(
                retroArchCommand('VERSION', { port: port + 1, expectReply: true, timeoutMs: 100 }),
            ).rejects.toThrow(/didn't answer/);
        } finally {
            server.close();
        }
    });
});
