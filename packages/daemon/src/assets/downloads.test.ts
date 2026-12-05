import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch, type FakeRoute } from '../testing/plugin-release.js';
import {
    DOWNLOAD_MAX_BYTES,
    DownloadCache,
    DownloadFailedError,
    downloadInputs,
    downloadInputsOrReport,
    publicDownloadCache,
} from './downloads.js';

const URL_A = 'https://example.com/source.tar.gz';
const body = Buffer.from('the source tarball');
const sha = createHash('sha256').update(body).digest('hex');
const download = { id: 'source', url: URL_A, sha256: sha };

function cache(routes: Array<[string, FakeRoute]>) {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-downloads-')), 'downloads');
    const net = fakeFetch(new Map(routes));
    return { dir, net, cache: new DownloadCache(dir, net.fetch, () => {}) };
}

describe('DownloadCache', () => {
    it('fetches a download once, keeping it under its hash', async () => {
        const { dir, net, cache: c } = cache([[URL_A, body]]);
        const file = await c.fileFor(download);
        expect(file).toBe(path.join(dir, sha));
        expect(fs.readFileSync(file)).toEqual(body);
        expect(await c.fileFor(download)).toBe(file);
        expect(net.requests).toEqual([URL_A]);
        expect(fs.readdirSync(dir)).toEqual([sha]);
    });

    it('refuses bytes whose sha256 is not the pinned one, keeping nothing', async () => {
        const { dir, cache: c } = cache([[URL_A, Buffer.from('other bytes')]]);
        await expect(c.fileFor(download)).rejects.toThrow(
            /has sha256 [0-9a-f]{64}, the plugin pins/,
        );
        expect(fs.existsSync(dir)).toBe(false);
    });

    it('follows a redirect only to a public https URL', async () => {
        const moved = 'https://cdn.example.com/source.tar.gz';
        const ok = cache([
            [URL_A, { location: moved }],
            [moved, body],
        ]);
        expect(fs.readFileSync(await ok.cache.fileFor(download))).toEqual(body);
        const local = cache([[URL_A, { location: 'https://192.168.1.1/source.tar.gz' }]]);
        await expect(local.cache.fileFor(download)).rejects.toThrow(/local network address/);
        const plain = cache([[URL_A, { location: 'http://example.com/source.tar.gz' }]]);
        await expect(plain.cache.fileFor(download)).rejects.toThrow(/only https/);
    });

    it('refuses a download over the size cap', async () => {
        const big = Buffer.alloc(DOWNLOAD_MAX_BYTES + 1);
        const { cache: c } = cache([[URL_A, big]]);
        await expect(c.fileFor(download)).rejects.toThrow(/larger than/);
    });

    it('fails on an HTTP error', async () => {
        const { cache: c } = cache([]);
        await expect(c.fileFor(download)).rejects.toThrow(/HTTP 404/);
    });

    afterEach(() => vi.restoreAllMocks());
    it('leaves no partial file when the write fails', async () => {
        const { dir, cache: c } = cache([[URL_A, body]]);
        vi.spyOn(fs, 'renameSync').mockImplementation(() => {
            throw new Error('disk full');
        });
        await expect(c.fileFor(download)).rejects.toThrow(/disk full/);
        expect(fs.readdirSync(dir)).toEqual([]);
    });
});

describe('publicDownloadCache', () => {
    it('refuses a name that resolves to the local network, before connecting', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-downloads-'));
        const c = publicDownloadCache(
            dir,
            () => Promise.resolve(['10.0.0.5']),
            () => {},
        );
        await expect(c.fileFor(download)).rejects.toThrow(/example.com is on the local network/);
    });
});

describe('downloadInputs', () => {
    it('names each download downloads/<id>, in order', async () => {
        const files = new Map([
            ['a', '/cache/1'],
            ['b', '/cache/2'],
        ]);
        const inputs = await downloadInputs(
            { fileFor: d => Promise.resolve(files.get(d.id) ?? '') },
            [
                { ...download, id: 'a' },
                { ...download, id: 'b' },
            ],
        );
        expect(inputs).toEqual([
            { path: '/cache/1', name: 'downloads/a' },
            { path: '/cache/2', name: 'downloads/b' },
        ]);
    });

    it('fetches no more once the job is stopped', async () => {
        const asked: string[] = [];
        let stop = false;
        const inputs = await downloadInputs(
            {
                fileFor: d => {
                    asked.push(d.id);
                    stop = true;
                    return Promise.resolve(`/cache/${d.id}`);
                },
            },
            [
                { ...download, id: 'a' },
                { ...download, id: 'b' },
            ],
            () => stop,
        );
        expect(asked).toEqual(['a']);
        expect(inputs).toEqual([{ path: '/cache/a', name: 'downloads/a' }]);
    });
});

/* Review fix: `gameslate extract-assets` turned a failed download into "Fatal GameSlate error"
 * and a stack */
describe('downloadInputsOrReport', () => {
    const failing = {
        fileFor: () => Promise.reject(new DownloadFailedError(download, `${URL_A}: HTTP 404`)),
    };

    it('reports a failed download in one line naming it and why, and gives null', async () => {
        const lines: string[] = [];
        const inputs = await downloadInputsOrReport(failing, [download], l => lines.push(l));
        expect(inputs).toBeNull();
        expect(lines).toEqual([`Download source failed: ${URL_A}: HTTP 404`]);
    });

    it('gives the inputs when every download arrives', async () => {
        const ok = { fileFor: () => Promise.resolve('/cache/1') };
        expect(await downloadInputsOrReport(ok, [download], () => {})).toEqual([
            { path: '/cache/1', name: 'downloads/source' },
        ]);
    });

    it('still throws an error that is not a download failing', async () => {
        const broken = {
            fileFor: () => {
                throw new TypeError('a bug');
            },
        };
        await expect(downloadInputsOrReport(broken, [download], () => {})).rejects.toThrow(
            TypeError,
        );
    });

    it('names the download when the fetch or its hash fails, but not a disk failure', async () => {
        const { cache: c } = cache([]);
        await expect(c.fileFor(download)).rejects.toThrow(
            new DownloadFailedError(download, `${URL_A}: HTTP 404`),
        );
        const wrong = cache([[URL_A, Buffer.from('other bytes')]]).cache;
        await expect(wrong.fileFor(download)).rejects.toBeInstanceOf(DownloadFailedError);
        const { cache: full } = cache([[URL_A, body]]);
        vi.spyOn(fs, 'renameSync').mockImplementation(() => {
            throw new Error('disk full');
        });
        const err = await full.fileFor(download).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(Error);
        expect(err).not.toBeInstanceOf(DownloadFailedError);
    });
});
