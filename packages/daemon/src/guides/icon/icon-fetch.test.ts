import { describe, expect, it } from 'vitest';
import type { FetchFn } from '../../install/fetch-plugin.js';
import { fetchGuideIcon } from './icon-fetch.js';
import { ICON_MAX_FILE_BYTES } from './png-decode.js';
import { makePng } from './png-fixtures.js';

const ORIGIN = 'https://www.ign.com';
const FAVICON = `${ORIGIN}/favicon.ico`;
const png = () => new Uint8Array(makePng({ width: 4, height: 4 }));

describe('fetchGuideIcon asks for the icon', () => {
    it('GUIDES-12: at /favicon.ico of the origin, and makes the PNG the PC keeps', async () => {
        const asked: string[] = [];
        const fetchFn: FetchFn = url => {
            asked.push(url);
            return Promise.resolve(new Response(png()));
        };
        const icon = await fetchGuideIcon(fetchFn, ORIGIN);
        expect(asked).toEqual([FAVICON]);
        expect(icon?.subarray(1, 4).toString('latin1')).toBe('PNG');
    });

    it('GUIDES-12: a body that never ends is cut off at the size limit and the download stopped', async () => {
        let cancelled = false;
        let sent = 0;
        const endless = new ReadableStream<Uint8Array>({
            pull(controller) {
                sent += 64 * 1024;
                controller.enqueue(new Uint8Array(64 * 1024));
            },
            cancel() {
                cancelled = true;
            },
        });
        const fetchFn: FetchFn = () => Promise.resolve(new Response(endless));
        expect(await fetchGuideIcon(fetchFn, ORIGIN)).toBeNull();
        expect(cancelled).toBe(true);
        expect(sent).toBeLessThanOrEqual(ICON_MAX_FILE_BYTES + 3 * 64 * 1024);
    });

    it('GUIDES-12: a Content-Length past the limit is refused before the body is touched', async () => {
        let touched = false;
        const fetchFn: FetchFn = () => {
            const resp = new Response('x', { headers: { 'content-length': '999999' } });
            Object.defineProperty(resp, 'body', {
                get() {
                    touched = true;
                    return null;
                },
            });
            return Promise.resolve(resp);
        };
        expect(await fetchGuideIcon(fetchFn, ORIGIN)).toBeNull();
        expect(touched).toBe(false);
    });

    it('GUIDES-12: follows at most three redirects, then has no icon', async () => {
        const asked: string[] = [];
        const fetchFn: FetchFn = url => {
            asked.push(url);
            return Promise.resolve(
                new Response('', { status: 302, headers: { location: `/hop${asked.length}.ico` } }),
            );
        };
        expect(await fetchGuideIcon(fetchFn, ORIGIN)).toBeNull();
        expect(asked).toHaveLength(4);
    });

    it('GUIDES-12: a redirect within the limit reaches the icon', async () => {
        const fetchFn: FetchFn = url =>
            Promise.resolve(
                url === FAVICON
                    ? new Response('', { status: 301, headers: { location: '/a.png' } })
                    : new Response(png()),
            );
        expect(await fetchGuideIcon(fetchFn, ORIGIN)).not.toBeNull();
    });

    it('GUIDES-12: a request that fails, or a status that is not 200, is no icon', async () => {
        expect(await fetchGuideIcon(() => Promise.reject(new Error('down')), ORIGIN)).toBeNull();
        const notFound: FetchFn = () => Promise.resolve(new Response('', { status: 404 }));
        expect(await fetchGuideIcon(notFound, ORIGIN)).toBeNull();
    });
});
