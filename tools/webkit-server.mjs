#!/usr/bin/env node
/*
 * The laptop's WebKit for a remote demo (remote-demo.mjs, docs/remote-check.md), run inside a
 * namespace that has no network but its own loopback and none of this user's files but Node,
 * node_modules, WebKit and this folder (`webkitNamespace` in remote-demo-webkit.mjs). Playwright's
 * run-server listens on that loopback; this file stands in front of it on a unix socket, which
 * the laptop's ssh forwards to the PC's run, and lets through one connection only: the first,
 * asking for WebKit, at the run's token path, with its network exposed as the client's loopback
 * and no launch options. Then it stops listening, and ends when that connection does.
 *
 * Why the gate: a plain run-server lets any client that has the token choose its browser
 * (Chromium's CDP can write files) and what network to expose, and queues a second client for
 * when the first leaves (the security review of 2026-12-23).
 *
 *   node tools/webkit-server.mjs <socket path> <token path>
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

/* a WebSocket upgrade's head is a few hundred bytes; more is not a Playwright client */
export const MAX_HEAD_BYTES = 16 * 1024;

/**
 * Whether the head of an HTTP upgrade request may reach the server: `true`, or why not. Header
 * names are case-free; a header given twice is refused.
 */
export function admitUpgrade(head, token) {
    const [requestLine, ...lines] = head.split('\r\n');
    if (requestLine !== `GET ${token}?browser=webkit HTTP/1.1`)
        return `the request line ${JSON.stringify(requestLine)} isn't WebKit at the run's path`;
    const headers = new Map();
    for (const line of lines.filter(Boolean)) {
        const colon = line.indexOf(':');
        if (colon <= 0) return `a malformed header line ${JSON.stringify(line)}`;
        const name = line.slice(0, colon).trim().toLowerCase();
        if (headers.has(name)) return `the header ${name} is given twice`;
        headers.set(name, line.slice(colon + 1).trim());
    }
    if (headers.get('x-playwright-proxy') !== '<loopback>')
        return "the client's exposed network isn't its loopback";
    const browser = headers.get('x-playwright-browser');
    if (browser !== undefined && browser !== 'webkit') return `the browser asked is ${browser}`;
    if (headers.has('x-playwright-launch-options')) return 'the client sent launch options';
    /* an upgrade, so the connection can carry no second HTTP request past this check */
    if (headers.get('upgrade')?.toLowerCase() !== 'websocket')
        return "it isn't a WebSocket upgrade";
    if (!/(^|,)\s*upgrade\s*(,|$)/i.test(headers.get('connection') ?? ''))
        return "its Connection header doesn't say upgrade";
    return true;
}

/** Whether run-server's first bytes on the connection are its switch to WebSocket. */
export const isSwitch = reply => reply.startsWith('HTTP/1.1 101 ');

/** Reads a connection's request head (to the blank line), or undefined when it's too long. */
function readHead(socket) {
    return new Promise((resolve, reject) => {
        let got = Buffer.alloc(0);
        const onData = chunk => {
            got = Buffer.concat([got, chunk]);
            const end = got.indexOf('\r\n\r\n');
            if (end < 0 && got.length <= MAX_HEAD_BYTES) return;
            socket.off('data', onData);
            socket.pause();
            /* nothing may follow the head before the server has answered it */
            const extra = end >= 0 && got.length !== end + 4;
            resolve(
                end < 0 || extra
                    ? undefined
                    : { head: got.subarray(0, end).toString('latin1'), all: got },
            );
        };
        socket.on('data', onData);
        socket.once('error', reject);
        socket.once('end', () => resolve(undefined));
    });
}

/** Starts run-server on this namespace's loopback; resolves to its port. */
function startRunServer(cli, token) {
    const child = spawn(
        process.execPath,
        [
            cli,
            'run-server',
            '--host',
            '127.0.0.1',
            '--port',
            '0',
            '--path',
            token,
            '--max-clients',
            '1',
        ],
        { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    return new Promise((resolve, reject) => {
        let out = '';
        child.stdout.on('data', chunk => {
            out += chunk;
            const port = /Listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(out)?.[1];
            if (port !== undefined) resolve({ port: Number(port), child });
        });
        child.once('error', reject);
        child.once('exit', code =>
            reject(new Error(`run-server exited ${code} before it listened`)),
        );
    });
}

async function main([socketPath, token, cli]) {
    if (!socketPath || !/^\/[0-9a-f]{32}$/.test(token ?? '') || !cli)
        throw new Error('usage: webkit-server.mjs <socket path> <token path> <playwright cli>');
    const { port, child } = await startRunServer(cli, token);
    const gate = net.createServer(async client => {
        gate.close();
        fs.rmSync(socketPath, { force: true });
        const end = why => {
            console.error(`webkit-server: ${why}`);
            client.destroy();
            child.kill();
        };
        const read = await readHead(client).catch(e => ({ error: e }));
        if (read === undefined || 'error' in read) return end('no request head');
        const verdict = admitUpgrade(read.head, token);
        if (verdict !== true) return end(`refused: ${verdict}`);
        const upstream = net.connect(port, '127.0.0.1', () => upstream.write(read.all));
        /* the client's next bytes go through only once the server has switched to WebSocket:
         * a refused upgrade on a kept-alive connection would take another request */
        upstream.once('data', reply => {
            if (!isSwitch(reply.toString('latin1'))) return end('run-server refused the upgrade');
            client.write(reply);
            client.pipe(upstream);
            upstream.pipe(client);
            client.resume();
        });
        /* Recovered: either side closing ends the server, which is one connection's */
        const done = () => {
            client.destroy();
            upstream.destroy();
            child.kill();
        };
        client.on('close', done);
        upstream.on('close', done);
        client.on('error', done);
        upstream.on('error', done);
    });
    gate.listen(socketPath, () => console.log('ready'));
    child.once('exit', () => process.exit(0));
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main(process.argv.slice(2)).catch(e => {
        console.error(`webkit-server: ${e.message ?? e}`);
        process.exit(1);
    });
