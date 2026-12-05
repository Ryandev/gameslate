import dgram from 'node:dgram';
import { describe, expect, it } from 'vitest';
import { firstBusyUdpPort } from './udp-ports.js';

describe('firstBusyUdpPort', () => {
    it('names a port another socket holds, and null once it is let go', async () => {
        const holder = dgram.createSocket('udp4');
        await new Promise<void>(resolve => holder.bind(0, '127.0.0.1', resolve));
        const port = holder.address().port;
        expect(await firstBusyUdpPort([port])).toBe(port);
        await new Promise<void>(resolve => holder.close(() => resolve()));
        expect(await firstBusyUdpPort([port])).toBeNull();
    });
});
