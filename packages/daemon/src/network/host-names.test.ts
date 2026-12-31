import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostNamesFor } from './host-names.js';
import { MabelDaemon } from '../server.js';

describe('hostNamesFor', () => {
    it("lists the machine's own .local name before the daemon's", () => {
        expect(hostNamesFor('n64mini', 'mabel-n64mini.local')).toEqual([
            'n64mini.local',
            'mabel-n64mini.local',
        ]);
    });
});

describe('host routes on a running daemon', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hostnames-'));
    let base = '';
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    beforeAll(async () => {
        await daemon.start();
        base = `http://127.0.0.1:${daemon.port}`;
    });
    afterAll(async () => {
        await daemon.stop();
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('reports the port the system gave for port 0, and refuses to before it listens', () => {
        expect(daemon.port).toBeGreaterThan(0);
        const idle = new MabelDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        expect(() => idle.port).toThrow(/not listening/);
    });

    it("/api/hostnames gives this machine's names", async () => {
        const res = await fetch(`${base}/api/hostnames`);
        expect(res.status).toBe(200);
        const host = os
            .hostname()
            .replace(/[^a-zA-Z0-9-]/g, '-')
            .toLowerCase();
        expect(await res.json()).toEqual({
            names: [`${host}.local`, `mabel-${host}.local`],
            /* no https yet: the network switch is off */
            httpsName: null,
        });
    });

    it('/api/ping answers any origin, so a page on the IP can reach it by name', async () => {
        const res = await fetch(`${base}/api/ping`, {
            headers: { Origin: 'http://192.168.1.20:4310' },
        });
        expect(res.status).toBe(200);
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(await res.json()).toEqual({ ok: true });
    });

    it("/api/ping's preflight allows a private-network request", async () => {
        const res = await fetch(`${base}/api/ping`, { method: 'OPTIONS' });
        expect(res.status).toBe(204);
        expect(res.headers.get('access-control-allow-origin')).toBe('*');
        expect(res.headers.get('access-control-allow-private-network')).toBe('true');
    });

    /* a .local name and any http AI server the player sets up on the device (CHAT-03); https
     * only to the four fixed-address providers (SETTINGS-29, decided 2026-12-12) */
    it("CHAT-03: the page's CSP lets it fetch a .local name, any http AI address and the providers", async () => {
        fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><head></head><p>ok</p>');
        const csp = (await fetch(`${base}/`)).headers.get('content-security-policy') ?? '';
        const connect = csp.split(';').find(d => d.trim().startsWith('connect-src')) ?? '';
        expect(connect.trim().split(/\s+/)).toEqual([
            'connect-src',
            "'self'",
            'ws:',
            'wss:',
            'http:',
            'https://api.anthropic.com',
            'https://api.openai.com',
            'https://generativelanguage.googleapis.com',
            'https://openrouter.ai',
        ]);
    });
});
