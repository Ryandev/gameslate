import { render } from '../testing/render.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    buildOfDocument,
    createAppUpdate,
    RELOADED_FOR_KEY,
    typingInProgress,
    type AppUpdateDeps,
} from './appUpdate.js';
import { reloadIsHeld, useReloadHold } from './reloadHold.js';

function memoryStorage(): AppUpdateDeps['storage'] {
    const map = new Map<string, string>();
    return {
        getItem: key => map.get(key) ?? null,
        setItem: (key, value) => void map.set(key, value),
    };
}

function setup(own: string, served: Array<string | null>, held: () => boolean = () => false) {
    const answers = [...served];
    const reload = vi.fn();
    const storage = memoryStorage();
    const update = createAppUpdate({
        ownBuild: own,
        askServedBuild: () => Promise.resolve(answers.shift() ?? null),
        reload,
        held,
        storage,
    });
    return { update, reload, storage };
}

describe('the page reloads itself for a new web app', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('SHELL-62: reloads once when the PC serves another app than the page runs', async () => {
        const { update, reload } = setup('/assets/a.js', ['/assets/b.js']);
        await update.check();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('SHELL-68: a page of the same app never reloads', async () => {
        const { update, reload } = setup('/assets/a.js', ['/assets/a.js']);
        await update.check();
        expect(reload).not.toHaveBeenCalled();
    });

    it('SHELL-68: a page with no built files of its own (the dev server) never reloads', async () => {
        const { update, reload } = setup('', ['/assets/b.js']);
        await update.check();
        expect(reload).not.toHaveBeenCalled();
    });

    it("SHELL-66: a PC that can't be asked changes nothing", async () => {
        const { update, reload } = setup('/assets/a.js', [null]);
        await update.check();
        expect(reload).not.toHaveBeenCalled();
    });

    it('SHELL-66: the same build is reloaded for once, a different one again', async () => {
        const first = setup('/assets/a.js', ['/assets/b.js']);
        await first.update.check();
        expect(first.reload).toHaveBeenCalledTimes(1);
        expect(first.storage.getItem(RELOADED_FOR_KEY)).toBe('/assets/a.js>/assets/b.js');

        /* the page that came back still runs a (cached) and the PC still serves b: no loop */
        const again = createAppUpdate({
            ownBuild: '/assets/a.js',
            askServedBuild: () => Promise.resolve('/assets/b.js'),
            reload: first.reload,
            held: () => false,
            storage: first.storage,
        });
        await again.check();
        expect(first.reload).toHaveBeenCalledTimes(1);

        const next = createAppUpdate({
            ownBuild: '/assets/a.js',
            askServedBuild: () => Promise.resolve('/assets/c.js'),
            reload: first.reload,
            held: () => false,
            storage: first.storage,
        });
        await next.check();
        expect(first.reload).toHaveBeenCalledTimes(2);
    });

    it('SHELL-66: a PC rolled back to a build the tab once reloaded for reloads it again, once', async () => {
        const first = setup('/assets/x.js', ['/assets/a.js']);
        await first.update.check();
        expect(first.reload).toHaveBeenCalledTimes(1);

        /* the tab later moved on to b; the PC goes back to a */
        const back = createAppUpdate({
            ownBuild: '/assets/b.js',
            askServedBuild: () => Promise.resolve('/assets/a.js'),
            reload: first.reload,
            held: () => false,
            storage: first.storage,
        });
        await back.check();
        expect(first.reload).toHaveBeenCalledTimes(2);

        /* and the page that comes back still on b is not sent round again */
        const loop = createAppUpdate({
            ownBuild: '/assets/b.js',
            askServedBuild: () => Promise.resolve('/assets/a.js'),
            reload: first.reload,
            held: () => false,
            storage: first.storage,
        });
        await loop.check();
        expect(first.reload).toHaveBeenCalledTimes(2);
    });

    it('SHELL-65: waits while something is half done, then reloads', async () => {
        let held = true;
        const { update, reload } = setup('/assets/a.js', ['/assets/b.js'], () => held);
        await update.check();
        await vi.advanceTimersByTimeAsync(5000);
        expect(reload).not.toHaveBeenCalled();
        held = false;
        await vi.advanceTimersByTimeAsync(1000);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('SHELL-65: a second check while one waits does not reload twice', async () => {
        let held = true;
        const { update, reload } = setup(
            '/assets/a.js',
            ['/assets/b.js', '/assets/b.js'],
            () => held,
        );
        await update.check();
        await update.check();
        held = false;
        await vi.advanceTimersByTimeAsync(1000);
        expect(reload).toHaveBeenCalledTimes(1);
    });
});

describe('what the page runs and what holds a reload', () => {
    afterEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
    });

    it("SHELL-67: the page's build is its /assets/ file names, sorted, and nothing else", () => {
        document.head.innerHTML =
            '<script type="module" src="/assets/index-2.js"></script>' +
            '<link rel="stylesheet" href="/assets/index-1.css">' +
            '<link rel="manifest" href="/manifest.webmanifest">';
        expect(buildOfDocument(document)).toBe('/assets/index-1.css,/assets/index-2.js');
    });

    it("SHELL-67: reads a built page's markup the way the PC does (app-build.test.ts holds the same text)", () => {
        document.head.innerHTML =
            '<link rel="manifest" href="/manifest.webmanifest">' +
            '<script type="module" crossorigin src="/assets/index-Bq2.js"></script>' +
            '<link rel="modulepreload" crossorigin href="/assets/vendor-9xZ.js">' +
            '<link rel="stylesheet" crossorigin href="/assets/index-Aa1.css">';
        expect(buildOfDocument(document)).toBe(
            '/assets/index-Aa1.css,/assets/index-Bq2.js,/assets/vendor-9xZ.js',
        );
    });

    it('SHELL-67: a document with no built files has an empty build', () => {
        document.head.innerHTML = '<script type="module" src="/src/main.tsx"></script>';
        expect(buildOfDocument(document)).toBe('');
    });

    it('SHELL-65: text typed in the box in hand holds a reload, an empty box does not', () => {
        document.body.innerHTML = '<textarea id="t"></textarea>';
        const box = document.getElementById('t');
        if (!(box instanceof HTMLTextAreaElement)) throw new Error('no textarea');
        box.focus();
        expect(typingInProgress(document)).toBe(false);
        box.value = 'half a question';
        expect(typingInProgress(document)).toBe(true);
    });

    it('SHELL-65: a screen holds the reload while it says so, and lets go on unmount', () => {
        function Screen({ busy }: { busy: boolean }) {
            useReloadHold(busy);
            return null;
        }
        const view = render(<Screen busy={true} />);
        expect(reloadIsHeld()).toBe(true);
        view.rerender(<Screen busy={false} />);
        expect(reloadIsHeld()).toBe(false);
        view.rerender(<Screen busy={true} />);
        view.unmount();
        expect(reloadIsHeld()).toBe(false);
    });
});
