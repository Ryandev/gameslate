import { guardNotNull } from '@mabelguide/sdk';
import { act } from 'react';
import { vi } from 'vitest';

/* A PC whose answers a test lets in one at a time and in any order, for what a page does when an
 * older answer comes after a newer one, or none comes at all. */

interface Asked {
    /** "GET /api/pairing" */
    what: string;
    body: string | null;
    answer: (json: unknown, status?: number) => Promise<void>;
    /** nothing answers: the connection dropped */
    drop: () => Promise<void>;
}

/** Holds every request until the test answers it. `asked` is every one so far, oldest first. */
export function heldPc() {
    const asked: Asked[] = [];
    /* the stub itself is not needed: a test reads `asked` */
    void vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            let resolve: (res: Response) => void = () => undefined;
            let reject: (e: Error) => void = () => undefined;
            const promise = new Promise<Response>((yes, no) => {
                [resolve, reject] = [yes, no];
            });
            asked.push({
                what: `${init?.method ?? 'GET'} ${url}`,
                body: typeof init?.body === 'string' ? init.body : null,
                answer: (json, status = 200) =>
                    act(async () => {
                        resolve(new Response(JSON.stringify(json), { status }));
                        await new Promise(done => setImmediate(done));
                    }),
                drop: () =>
                    act(async () => {
                        reject(new TypeError('Failed to fetch'));
                        await new Promise(done => setImmediate(done));
                    }),
            });
            return promise;
        }),
    );
    /** The last request of that kind. */
    const last = (what: string): Asked => {
        const found = asked.filter(a => a.what === what).at(-1);
        guardNotNull(found, () => `never asked ${what}: ${asked.map(a => a.what).join(', ')}`);
        return found;
    };
    return { asked, last, count: (what: string) => asked.filter(a => a.what === what).length };
}
