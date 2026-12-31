import type http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routeServer } from '../testing/route-server.js';
import { InstallRoutes } from './install-routes.js';
import type { PluginInstaller } from './installer.js';

/*
 * The two moments of PLUGINS-21 that come through the install routes: the daemon's start (after
 * the installer's choice is read) and Settings → Plugins opening (POST /api/plugins/check).
 */

let server: http.Server | null = null;
afterEach(() => {
    server?.close();
});

const NOT_DUE = { asked: false, why: 'not-due' } as const;

function checker(failing = false) {
    const check = vi.fn((_moment: string) =>
        failing ? Promise.reject(new Error('boom')) : Promise.resolve(NOT_DUE),
    );
    return { check };
}

describe('the plugin list through the install routes (PLUGINS-21)', () => {
    it('PLUGINS-21: Settings → Plugins opening asks the list, and its failure is not the cog’s', async () => {
        const list = checker(true);
        const seen = vi.spyOn(console, 'error').mockImplementation(() => {});
        const checkForUpdates = vi.fn(() => Promise.resolve());
        /* a test double: the check route reads only this member */
        const installer = { checkForUpdates } as unknown as PluginInstaller;
        const routes = new InstallRoutes(installer);
        routes.listChecker = list;
        server = routeServer(routes.routes());
        await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        const answer = await fetch(`http://127.0.0.1:${port}/api/plugins/check`, {
            method: 'POST',
            body: '{}',
        });
        expect(answer.status).toBe(200);
        expect(list.check).toHaveBeenCalledWith('settings-opened');
        await vi.waitFor(() => expect(seen).toHaveBeenCalled());
        seen.mockRestore();
    });

    it('PLUGINS-21: the start asks the list once the installer’s choice is read, before it installs', async () => {
        const order: string[] = [];
        const list = {
            check: vi.fn((m: string) => (order.push(`ask ${m}`), Promise.resolve(NOT_DUE))),
        };
        const installer = {
            adoptChoice: vi.fn(() => (order.push('choice'), Promise.resolve())),
            wanted: () => ({ demo: {} }),
            installWanted: vi.fn(
                () => (order.push('install'), Promise.resolve({ kind: 'installed' })),
            ),
        };
        /* a test double: first-start.ts reads only these members */
        const routes = new InstallRoutes(
            installer as unknown as PluginInstaller,
            undefined,
            '/nowhere/wanted.json',
            { now: () => 0, after: () => () => {} },
        );
        routes.listChecker = list;
        routes.startFirstStart();
        await vi.waitFor(() => expect(order).toContain('install'));
        expect(order.slice(0, 2)).toEqual(['choice', 'ask start']);
        routes.stop();
    });

    it('PLUGINS-21: with no installer’s choice file the start asks at once', () => {
        const list = checker();
        const routes = new InstallRoutes(
            /* a test double: nothing of the installer is read */
            {} as unknown as PluginInstaller,
        );
        routes.listChecker = list;
        routes.startFirstStart();
        expect(list.check).toHaveBeenCalledWith('start');
    });

    it('PLUGINS-21: the start asks even when the installer’s choice can’t be read', async () => {
        const list = checker();
        const installer = { adoptChoice: () => Promise.reject(new Error('damaged')) };
        const routes = new InstallRoutes(
            /* a test double: first-start.ts reads only adoptChoice here */
            installer as unknown as PluginInstaller,
            undefined,
            '/nowhere/wanted.json',
        );
        routes.listChecker = list;
        routes.startFirstStart();
        await vi.waitFor(() => expect(list.check).toHaveBeenCalledWith('start'));
    });
});
