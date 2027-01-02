#!/usr/bin/env node
/*
 * github.com as a throwaway Windows machine sees it (docs/specs/windows.md, WINDOWS-30): Mabel's own
 * releases, and those of a plugin made up for the run (WINDOWS-35), come from a folder on that machine,
 * and everything else, the real plugins' releases, is asked of the real GitHub and handed on as it is.
 * It is reached through the machine's hosts file and a certificate only the Mabels of that run are told
 * to trust; Mabel's own rules about which hosts and addresses it asks are as in any release.
 *   node tools/windows-path-github.mjs <releases folder> <certificates folder> <log file>
 */
import dns from 'node:dns/promises';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** An address set aside for documents (RFC 5737): no real machine has it. */
export const GITHUB_HERE = '203.0.113.10';
export const LATEST_FILE = 'latest';
const OWN_RELEASES = '/mabelguide/mabelguide/releases/';
/** The made-up plugin's address: never asked of the real GitHub, which has no such repository. */
export const MADE_UP_REPO = 'mabelguide/made-up-plugin-of-a-check';
export const MADE_UP_FOLDER = 'made-up-plugin';
const MADE_UP_PLACE = `/${MADE_UP_REPO}/`;
const HTTPS_PORT = 443;
const UPSTREAM_MS = 120_000;
const LISTEN_TRIES = 30;
const LISTEN_AGAIN_MS = 1000;

const newestIn = (folder, name) => {
    const latest = path.join(folder, LATEST_FILE);
    const version = fs.existsSync(latest) ? fs.readFileSync(latest, 'utf8').trim() : 'none';
    return path.join(folder, version, name);
};

/* every path of the made-up plugin is answered here, one that names nothing too */
function madeUpFile(folder, asked) {
    const newest = /^releases\/latest\/download\/([\w.-]+)$/.exec(asked);
    if (newest) return newestIn(folder, newest[1]);
    const numbered = /^releases\/download\/v(\d+\.\d+\.\d+)\/([\w.-]+)$/.exec(asked);
    return numbered
        ? path.join(folder, numbered[1], numbered[2])
        : path.join(folder, 'none', 'none');
}

/** What a path of github.com means here: a file of the releases folder, or `null` for the real one.
 * The newest release is the one `latest` names, none while there is no such file. */
export function ownReleaseFile(releases, pathname) {
    if (pathname.startsWith(MADE_UP_PLACE))
        return madeUpFile(
            path.join(releases, MADE_UP_FOLDER),
            pathname.slice(MADE_UP_PLACE.length),
        );
    if (!pathname.startsWith(OWN_RELEASES)) return null;
    const asked = pathname.slice(OWN_RELEASES.length);
    const newest = /^latest\/download\/([\w.-]+)$/.exec(asked);
    const numbered = /^download\/v(999\.\d+\.\d+)\/([\w.-]+)$/.exec(asked);
    if (numbered) return path.join(releases, numbered[1], numbered[2]);
    return newest ? newestIn(releases, newest[1]) : null;
}

function sendFile(file, response) {
    if (!fs.existsSync(file)) {
        response.writeHead(404).end();
        return 404;
    }
    const bytes = fs.readFileSync(file);
    response.writeHead(200, { 'Content-Length': bytes.length }).end(bytes);
    return 200;
}

function handOn(address, request, response) {
    return new Promise(resolve => {
        const failed = error => {
            console.error(`${request.url}: ${error.message}`);
            if (!response.headersSent) response.writeHead(502);
            response.end();
            resolve(502);
        };
        const upstream = https.request(
            {
                host: address,
                servername: 'github.com',
                method: 'GET',
                path: request.url,
                headers: { Host: 'github.com', 'User-Agent': 'mabel-windows-path', Accept: '*/*' },
                timeout: UPSTREAM_MS,
            },
            answer => {
                response.writeHead(answer.statusCode, answer.headers);
                answer.pipe(response);
                answer.on('error', failed);
                answer.on('end', () => resolve(answer.statusCode));
            },
        );
        upstream.on('timeout', () => upstream.destroy(new Error('no answer')));
        upstream.on('error', failed);
        upstream.end();
    });
}

/** The requests among a log's lines, each written as it came in, answered yet or not. */
export const requestsIn = log =>
    log
        .split('\n')
        .filter(line => line !== '')
        .map(line => JSON.parse(line))
        .filter(({ from }) => from === 'here' || from === 'GitHub');

/** How many of `requests` asked Mabel's own releases, served here, for a file ending so. */
export const askedHere = (requests, ending) =>
    requests.filter(({ from, pathname }) => from === 'here' && pathname.endsWith(ending)).length;

/** How often a Mabel looked for a newer version of itself: every look reads this one file. */
export const looksIn = requests => askedHere(requests, '/update-manifest.json');

/** Answers one request. It is noted before it is answered: read any later, "no request" would also be
 * true of one still waiting for the real GitHub. */
export const answerWith =
    ({ releases, note, askGitHub }) =>
    async (request, response) => {
        const { pathname } = new URL(request.url, 'https://github.com');
        const own = ownReleaseFile(releases, pathname);
        note({ at: Date.now(), from: own === null ? 'GitHub' : 'here', pathname });
        const status = own === null ? await askGitHub(request, response) : sendFile(own, response);
        note({ at: Date.now(), from: 'answer', status, pathname });
    };

async function main([releases, certificates, logFile]) {
    /* asked of the name server itself, which the hosts file doesn't change */
    const [address] = await dns.resolve4('github.com');
    const note = line => fs.appendFileSync(logFile, `${JSON.stringify(line)}\n`);
    const server = https.createServer(
        {
            key: fs.readFileSync(path.join(certificates, 'github.key')),
            cert: fs.readFileSync(path.join(certificates, 'github.pem')),
        },
        answerWith({
            releases,
            note,
            askGitHub: (request, response) => handOn(address, request, response),
        }),
    );
    const listen = () => server.listen(HTTPS_PORT, GITHUB_HERE);
    let refused = 0;
    /* an address just added can't be listened on for a moment */
    server.on('error', error => {
        refused += 1;
        if (error.code !== 'EADDRNOTAVAIL' || refused > LISTEN_TRIES) throw error;
        setTimeout(listen, LISTEN_AGAIN_MS);
    });
    server.on('listening', () => note({ at: Date.now(), from: 'start' }));
    listen();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
