/*
 * Asking a running Mabel on this computer, and waiting for it. Nothing here belongs to one system: the
 * reader of Settings → Updates (windows-path-updates-page.mjs) is used on Linux too.
 */
import http from 'node:http';
import { performance } from 'node:perf_hooks';

const REQUEST_MS = 20_000;
const POLL_MS = 1000;

export const PORT = 4310;
export const PAGE = `http://localhost:${PORT}/`;

export async function waitFor(what, check, budgetMs) {
    const started = performance.now();
    for (;;) {
        const found = await check();
        if (found) return found;
        if (performance.now() - started > budgetMs)
            throw new Error(`${what}: not within ${budgetMs / 1000} s`);
        await new Promise(resolve => setTimeout(resolve, POLL_MS));
    }
}

/** Asks Mabel as its own page on this computer does; throws on any answer but a 2xx. Each time over a
 * connection of its own: one kept from before may be closing just as it is used, which Windows answers
 * with a reset. */
export function askMabel(route, body) {
    const text = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
        const request = http.request(
            {
                host: '127.0.0.1',
                port: PORT,
                path: route,
                method: text === undefined ? 'GET' : 'POST',
                headers: text === undefined ? {} : { 'Content-Type': 'application/json' },
                timeout: REQUEST_MS,
                agent: false,
            },
            answer => {
                let said = '';
                answer.setEncoding('utf8');
                answer.on('data', chunk => (said += chunk));
                answer.on('error', reject);
                answer.on('end', () => {
                    if (answer.statusCode >= 200 && answer.statusCode < 300)
                        resolve(JSON.parse(said));
                    else
                        reject(
                            new Error(
                                `${route} answered ${answer.statusCode}: ${said.slice(0, 300)}`,
                            ),
                        );
                });
            },
        );
        request.on('timeout', () => request.destroy(new Error(`${route}: no answer`)));
        request.on('error', reject);
        request.end(text);
    });
}

/** `askMabel`, or null while Mabel is stopped, starting or swapping itself. */
export async function askIfThere(route) {
    try {
        return await askMabel(route);
    } catch {
        /* Recovered: not listening at this moment; the caller asks again within its own budget */
        return null;
    }
}
