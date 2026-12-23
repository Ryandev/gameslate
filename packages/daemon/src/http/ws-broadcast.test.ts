import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { broadcastTo } from './ws-session.js';
import { MAX_BUFFERED_BYTES } from './ws-limits.js';

/* the parts of a screen's socket that broadcastTo reads */
function screen(bufferedAmount: number) {
    const ws = {
        readyState: WebSocket.OPEN,
        bufferedAmount,
        send: vi.fn(),
        terminate: vi.fn(),
    };
    return { ws, socket: ws as unknown as WebSocket };
}

describe('broadcastTo', () => {
    it('NETWORK-24: a screen that has not read MAX_BUFFERED_BYTES is cut off, and sent nothing more', () => {
        const slow = screen(MAX_BUFFERED_BYTES + 1);
        const fine = screen(1000);
        broadcastTo(new Set([slow.socket, fine.socket]), { type: 'guides:changed' }, false);
        expect(slow.ws.terminate).toHaveBeenCalledOnce();
        expect(slow.ws.send).not.toHaveBeenCalled();
        expect(fine.ws.send).toHaveBeenCalledOnce();
        expect(fine.ws.terminate).not.toHaveBeenCalled();
    });

    it('NETWORK-24: a screen exactly at the line is still sent to', () => {
        const edge = screen(MAX_BUFFERED_BYTES);
        broadcastTo(new Set([edge.socket]), { type: 'guides:changed' }, false);
        expect(edge.ws.send).toHaveBeenCalledOnce();
        expect(edge.ws.terminate).not.toHaveBeenCalled();
    });

    it('H7: a position frame is dropped for a screen that is behind, which stays connected', () => {
        const behind = screen(40_000);
        broadcastTo(new Set([behind.socket]), { type: 'guides:changed' }, true);
        expect(behind.ws.send).not.toHaveBeenCalled();
        expect(behind.ws.terminate).not.toHaveBeenCalled();
    });
});
