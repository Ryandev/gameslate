import { afterEach, describe, expect, it, vi } from 'vitest';
import { bytesText, downloads, getSize, readWithProgress } from './downloads.js';

afterEach(() => downloads.reset());

/* a body that arrives in the given pieces */
const pieces = (...sizes: number[]) =>
    new Response(
        new ReadableStream<Uint8Array>({
            start(c) {
                let n = 0;
                for (const size of sizes) c.enqueue(new Uint8Array(size).map(() => n++ % 256));
                c.close();
            },
        }),
    );

describe("the page's downloads", () => {
    it('DEMO-34: a body is read piece by piece, the bytes so far said after each, and the whole kept in order', async () => {
        const seen: number[] = [];
        const bytes = await readWithProgress(pieces(3, 2, 4), n => seen.push(n));
        expect(seen).toEqual([3, 5, 9]);
        expect([...new Uint8Array(bytes)]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("DEMO-34: the store keeps each download's bytes against the size the build wrote, done at its end, and a failed answer is thrown, not read", async () => {
        const changes: string[] = [];
        const stop = downloads.subscribe(() => {
            const d = downloads.get()['game/a.wad'];
            changes.push(`${d?.loaded}/${d?.total}${d?.done ? ' done' : ''}`);
        });
        const fetchFn = vi.fn((path: RequestInfo | URL) =>
            Promise.resolve(
                path === 'game/a.wad' ? pieces(4, 6) : new Response('', { status: 404 }),
            ),
        );
        await downloads.fetch(fetchFn, 'game/a.wad', 10);
        stop();
        expect(changes).toEqual(['0/10', '4/10', '10/10', '10/10 done']);
        await expect(downloads.fetch(fetchFn, 'game/b.wad', 3)).rejects.toThrow(
            'game/b.wad: HTTP 404',
        );
        /* the row says it failed, not "waiting" (#94's correctness review) */
        expect(downloads.get()['game/b.wad']).toEqual({
            loaded: 0,
            total: 3,
            done: false,
            failed: true,
        });
    });

    it('DEMO-34: a stream that breaks partway keeps the bytes it read and says it failed', async () => {
        let sent = false;
        const body = new ReadableStream<Uint8Array>({
            pull(c) {
                if (!sent) {
                    sent = true;
                    c.enqueue(new Uint8Array(4));
                } else c.error(new Error('connection reset'));
            },
        });
        await expect(downloads.track('game/c.wad', 10, new Response(body))).rejects.toThrow(
            'connection reset',
        );
        expect(downloads.get()['game/c.wad']).toEqual({
            loaded: 4,
            total: 10,
            done: false,
            failed: true,
        });
    });

    it('DEMO-34: a file of another size than the build measured is not it: said, and its row failed', async () => {
        await expect(
            downloads.track('game/d.wad', 10, new Response(new Uint8Array(6))),
        ).rejects.toThrow('game/d.wad: 6 bytes, the build measured 10');
        expect(downloads.get()['game/d.wad']).toMatchObject({ done: false, failed: true });
    });

    it('DEMO-34: a size the build did not write is a fault, said, never guessed', () => {
        expect(getSize({ 'a.wad': 5 }, 'a.wad')).toBe(5);
        expect(() => getSize({}, 'a.wad')).toThrow('the build wrote no size for a.wad');
    });

    it('DEMO-34: bytes are said in MB with one decimal, never rounded up to the total', () => {
        expect(bytesText(0, 28_795_076)).toBe('0.0 of 28.7 MB');
        expect(bytesText(28_790_000, 28_795_076)).toBe('28.7 of 28.7 MB');
        expect(bytesText(12_345_678, 28_800_000)).toBe('12.3 of 28.8 MB');
    });
});
