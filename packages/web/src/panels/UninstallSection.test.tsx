import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UninstallPostResponse, UninstallView } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import {
    browserUninstallApi,
    formatBytes,
    ASK_TIMEOUT_MS,
    POLL_MS,
    STILL_RUNNING_AFTER_MS,
    UninstallBody,
    UNREAD,
    type UninstallApi,
} from './UninstallSection.js';
import { LINUX_UNINSTALL_COMMANDS } from './UninstallLinux.js';

/* Settings → Uninstall GameSlate (docs/specs/uninstall.md), driven by the PC's answer and a
 * fake of what the page asks it. */

const FOLDER = 'C:\\Users\\user\\AppData\\Local\\Programs\\GameSlate';
const view = (over: Partial<UninstallView> = {}): UninstallView => ({
    here: true,
    install: { kind: 'installer', folder: FOLDER },
    dataFolders: ['~\\.config\\gameslate', '~\\.local\\share\\gameslate', '~\\.cache\\gameslate'],
    movedFolders: [],
    certificates: false,
    started: false,
    ...over,
});

/* the POST's answer, or a function giving it (a promise held open, a lost answer) */
function fakeApi(
    answer: UninstallPostResponse | (() => Promise<UninstallPostResponse>) = { kind: 'started' },
) {
    const posts: boolean[] = [];
    const state: { answers: boolean; cleared: number; started: boolean | null; pingMs: number } = {
        answers: true,
        cleared: 0,
        started: true,
        pingMs: 0,
    };
    const api: UninstallApi = {
        post: keepData => {
            posts.push(keepData);
            return typeof answer === 'function' ? answer() : Promise.resolve(answer);
        },
        /* an ask that takes `pingMs` of the (fake) clock to come back */
        ping: () =>
            new Promise(resolve => {
                const answers = state.answers;
                if (state.pingMs === 0) resolve(answers);
                else setTimeout(() => resolve(answers), state.pingMs);
            }),
        started: () => Promise.resolve(state.started),
        /* Date.now moves with vitest's fake timers */
        now: () => Date.now(),
        clearStorage: () => {
            state.cleared++;
        },
    };
    return { api, posts, state };
}

/* the screens from the tap on cover the whole page, in document.body, not the card */
const page = () => document.body.textContent ?? '';

async function settle() {
    await act(async () => {
        for (let i = 0; i < 5; i++) await Promise.resolve();
    });
}

/* moves the clock by `ms` one ask at a time, letting the page's promises and effects settle
 * after each (an ask's next timer is set by the render its answer causes) */
async function after(ms: number) {
    for (let left = ms; left > 0 || ms === 0; left -= POLL_MS) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(Math.min(left, POLL_MS));
        });
        if (ms === 0) return;
    }
}

afterEach(() => vi.useRealTimers());

const KEEP = /^Keep my GameSlate data/;

/* the labels of the buttons in the open popup */
const notice = (s: ReturnType<typeof render>) =>
    [...(s.container.querySelectorAll('[role="dialog"] button') ?? [])].map(b => b.textContent);

describe('UninstallSection', () => {
    it('SETTINGS-424: a page the PC doesn’t take as itself is told where to go, in a notice with nothing to tap but Close', () => {
        const s = render(<UninstallBody view={{ here: false }} error={null} />);
        expect(s.container.querySelector('[role="dialog"]')).toBeNull();
        s.click(s.button('Uninstall GameSlate'));
        expect(s.container.querySelector('[role="dialog"]')?.textContent).toContain(
            'Uninstall GameSlate on the PC itself: open GameSlate from its tray icon, then Settings → Danger zone → Uninstall GameSlate.',
        );
        expect(notice(s)).toEqual(['Close']);
    });

    it('SETTINGS-424, SETTINGS-588: a PC that hasn’t answered, or couldn’t be read, says so, and to reload', () => {
        const waiting = render(<UninstallBody view={null} error={null} />);
        waiting.click(waiting.button('Uninstall GameSlate'));
        expect(waiting.text()).toContain("The PC hasn't answered yet");
        waiting.unmount();
        const unread = render(<UninstallBody view={null} error={UNREAD} />);
        unread.click(unread.button('Uninstall GameSlate'));
        expect(unread.text()).toContain(UNREAD);
        /* SETTINGS-588: a page older than the PC suggests the reload that cures it */
        expect(unread.text()).toContain('Reload this page');
        expect(notice(unread)).toEqual(['Close']);
    });

    it('SETTINGS-424: an unpacked folder is told how to remove it; Linux and macOS that it isn’t offered', () => {
        const zip = render(
            <UninstallBody
                view={view({
                    install: { kind: 'unpacked', folder: 'C:\\Users\\user\\GameSlate-2.4.0' },
                })}
                error={null}
            />,
        );
        zip.click(zip.button('Uninstall GameSlate'));
        expect(zip.text()).toContain(
            'This GameSlate runs from an unpacked folder (C:\\Users\\user\\GameSlate-2.4.0): quit it from its tray icon and delete the folder. Your data is in ~\\.config\\gameslate, ~\\.local\\share\\gameslate, ~\\.cache\\gameslate: delete those too to remove it.',
        );
        expect(notice(zip)).toEqual(['Close']);
        zip.unmount();
        const other = render(
            <UninstallBody view={view({ install: { kind: 'unsupported' } })} error={null} />,
        );
        other.click(other.button('Uninstall GameSlate'));
        expect(other.text()).toContain(
            "Uninstalling from this page isn't offered on this computer yet.",
        );
        expect(notice(other)).toEqual(['Close']);
    });

    it('SETTINGS-770: a PC that says it is not Windows shows the Linux commands with Copy, writing them on the tap alone', async () => {
        const writeText = vi.fn(() => Promise.resolve());
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        const linux = render(
            <UninstallBody
                view={view({ install: { kind: 'unsupported' } })}
                error={null}
                pcOs="other"
            />,
        );
        linux.click(linux.button('Uninstall GameSlate'));
        expect(linux.text()).toContain(LINUX_UNINSTALL_COMMANDS.split('\n')[0]);
        expect(linux.text()).toContain('rm -rf ~/.local/share/gameslate');
        expect(linux.text()).toContain('~/.config/gameslate');
        expect(writeText).not.toHaveBeenCalled();
        act(() => linux.click(linux.button('Copy')));
        await act(async () => {});
        expect(writeText).toHaveBeenCalledWith(LINUX_UNINSTALL_COMMANDS);
        vi.unstubAllGlobals();
    });

    it('SETTINGS-770: with no clipboard (a phone at http://<ip>) Copy does nothing and the commands stay to select', () => {
        vi.stubGlobal('navigator', {});
        const r = render(
            <UninstallBody
                view={view({ install: { kind: 'unsupported' } })}
                error={null}
                pcOs="other"
            />,
        );
        r.click(r.button('Uninstall GameSlate'));
        act(() => r.click(r.button('Copy')));
        expect(r.text()).toContain('rm -rf ~/.local/share/gameslate');
        expect(r.text()).not.toContain('Copied');
        vi.unstubAllGlobals();
    });

    it('SETTINGS-770: Windows, and a PC that has not answered, show no commands', () => {
        for (const pcOs of ['windows', undefined] as const) {
            const r = render(
                <UninstallBody
                    view={view({ install: { kind: 'unsupported' } })}
                    error={null}
                    pcOs={pcOs}
                />,
            );
            r.click(r.button('Uninstall GameSlate'));
            expect(r.text()).not.toContain('systemctl');
            r.unmount();
        }
    });

    it('SETTINGS-423: the popup lists what goes, the data choice ticked with no size, and what stays', () => {
        const s = render(
            <UninstallBody
                view={view({ certificates: true, movedFolders: ['D:\\maps'] })}
                error={null}
                api={fakeApi().api}
            />,
        );
        /* a row until it is tapped: nothing said, nothing covering the page */
        expect(s.container.querySelector('[role="dialog"]')).toBeNull();
        expect(s.button('Uninstall GameSlate')?.getAttribute('aria-haspopup')).toBe('dialog');
        s.click(s.button('Uninstall GameSlate'));
        const t = s.text();
        for (const said of [
            `GameSlate's folder (${FOLDER})`,
            'the tray icon',
            'the Start menu entry and the desktop icon',
            "its entry in Windows' Apps list",
            "GameSlate's certificates",
            'map builds, notes and pins, settings and logs',
            'Another copy of GameSlate on this account uses the same data.',
            "GameSlate's certificate goes either way, so each phone sets up again next time.",
            'run Setup-GameSlate.cmd -Undo in that folder first',
            'Advanced settings → Inbound Rules → GameSlate → Delete',
            "An environment setting keeps data in D:\\maps: it isn't removed.",
        ])
            expect(t).toContain(said);
        expect(s.container.querySelector('.switch.on')).not.toBeNull();
        /* no size anywhere: Storage shows sizes */
        expect(t).not.toMatch(/\d\s?(MB|KB|GB|bytes)/);
        /* nothing covers the page until Uninstall is tapped */
        expect(document.body.querySelector('.uninstall-cover')).toBeNull();
        /* no certificates yet: neither line */
        s.unmount();
        const none = render(<UninstallBody view={view()} error={null} api={fakeApi().api} />);
        none.click(none.button('Uninstall GameSlate'));
        expect(none.text()).not.toContain('certificate');
    });

    /* the popup's Goes and Stays sections, apart (SETTINGS-162) */
    const sectionsOf = (s: ReturnType<typeof render>) => {
        const t = s.container.querySelector('[role="dialog"]')?.textContent ?? '';
        const goes = t.indexOf('Goes');
        const stays = t.indexOf('Stays');
        return { goes: t.slice(goes, stays), stays: t.slice(stays) };
    };

    it('SETTINGS-431: with the data kept, Goes names no data; unticked, Goes says the notes and pins go, with the other-copy warning, and Stays says what does stay', () => {
        const s = render(
            <UninstallBody
                view={view({ movedFolders: ['D:\\maps'] })}
                error={null}
                api={fakeApi().api}
            />,
        );
        s.click(s.button('Uninstall GameSlate'));
        const kept = sectionsOf(s);
        expect(kept.goes).not.toContain('notes and pins');
        expect(kept.goes).not.toContain('Another copy');
        expect(kept.stays).toContain('Your GameSlate data');
        s.click(s.button(KEEP));
        const gone = sectionsOf(s);
        expect(gone.goes).toContain(
            'your notes and pins, map builds, settings and logs (in ~\\.config',
        );
        expect(gone.goes).toContain(
            'Another copy of GameSlate on this account uses the same data.',
        );
        expect(gone.stays).not.toContain('Nothing of GameSlate stays');
        expect(gone.stays).toContain('Your games and saves');
        /* the Stays list's own line, not the note below the popup, which names the same folder */
        expect(gone.stays).toContain('Data an environment setting keeps elsewhere (D:\\maps)');
        expect(gone.stays).toContain('firewall rule');
        /* ticking it again takes the loss back out */
        s.click(s.button(KEEP));
        expect(sectionsOf(s).goes).not.toContain('notes and pins');
        s.unmount();
    });

    it('SETTINGS-431: Goes says a successful uninstall clears this browser’s settings and AI key', () => {
        const s = render(<UninstallBody view={view()} error={null} api={fakeApi().api} />);
        s.click(s.button('Uninstall GameSlate'));
        expect(sectionsOf(s).goes).toContain("this browser's settings and AI key");
    });

    it('SETTINGS-423: the popup is the one ask; Cancel changes nothing; Uninstall sends one POST with the choice', async () => {
        const { api, posts } = fakeApi();
        const s = render(<UninstallBody view={view()} error={null} api={api} />);
        s.click(s.button('Uninstall GameSlate'));
        expect(s.text()).toContain('Uninstall GameSlate from this computer?');
        expect(s.text()).toContain('kept for next time');
        s.click(s.button('Cancel'));
        expect(s.text()).not.toContain('Uninstall GameSlate from this computer?');
        expect(posts).toEqual([]);

        s.click(s.button('Uninstall GameSlate'));
        s.click(s.button(KEEP));
        expect(s.text()).toContain('your notes and pins, map builds, settings and logs (in');
        const yes = s.button('Uninstall');
        s.click(yes);
        /* the page is covered from the tap: nothing on it to tap again, the choice included */
        expect(page()).toContain('Uninstalling GameSlate: it is starting.');
        expect(s.button('Uninstall')).toBeUndefined();
        expect(s.button(KEEP)).toBeUndefined();
        await settle();
        expect(posts).toEqual([false]);
    });

    it('UNINSTALL-04: while the cover is up the page under it is inert and the cover holds the focus; a refusal gives the page back', async () => {
        let refuse: (a: UninstallPostResponse) => void = () => undefined;
        const { api } = fakeApi(() => new Promise(resolve => (refuse = resolve)));
        const app = document.createElement('div');
        document.body.append(app);
        try {
            const s = render(<UninstallBody view={view()} error={null} api={api} />);
            expect(app.hasAttribute('inert')).toBe(false);
            s.click(s.button('Uninstall GameSlate'));
            s.click(s.button('Uninstall'));
            const cover = document.body.querySelector('.uninstall-cover');
            expect(cover?.getAttribute('aria-modal')).toBe('true');
            expect(document.activeElement).toBe(cover);
            expect(app.hasAttribute('inert')).toBe(true);
            expect(cover?.hasAttribute('inert')).toBe(false);
            act(() => refuse({ kind: 'failed', reason: 'refused' }));
            await settle();
            expect(document.body.querySelector('.uninstall-cover')).toBeNull();
            expect(app.hasAttribute('inert')).toBe(false);
        } finally {
            app.remove();
        }
    });

    it('UNINSTALL-04: untouched, the choice sent is to keep the data', async () => {
        const { api, posts } = fakeApi();
        const s = render(<UninstallBody view={view()} error={null} api={api} />);
        s.click(s.button('Uninstall GameSlate'));
        s.click(s.button('Uninstall'));
        await settle();
        expect(posts).toEqual([true]);
    });

    it('UNINSTALL-08: the last screen names the choice that was sent: deleted, with no certificate lines', async () => {
        vi.useFakeTimers();
        const { api, state } = fakeApi();
        const s = render(<UninstallBody view={view()} error={null} api={api} />);
        s.click(s.button('Uninstall GameSlate'));
        s.click(s.button(KEEP));
        s.click(s.button('Uninstall'));
        await after(0);
        state.answers = false;
        await after(POLL_MS * 2);
        expect(page()).toContain('GameSlate has stopped');
        expect(page()).toContain('Your GameSlate data is deleted with it.');
        expect(page()).not.toContain('is kept');
        expect(page()).not.toContain('certificate');
        expect(state.cleared).toBe(1);
    });

    it('UNINSTALL-08: a lost answer is asked about, never said as "nothing was uninstalled" on a guess', async () => {
        vi.useFakeTimers();
        for (const [started, said] of [
            [
                false,
                "The PC's answer was lost, and it says no uninstall started: nothing was uninstalled.",
            ],
            [true, 'Uninstalling GameSlate: it is stopping.'],
            [null, 'Uninstalling GameSlate: it is stopping.'],
        ] as const) {
            const { api, state } = fakeApi(() => Promise.reject(new TypeError('Failed to fetch')));
            state.started = started;
            const s = render(<UninstallBody view={view()} error={null} api={api} />);
            s.click(s.button('Uninstall GameSlate'));
            s.click(s.button('Uninstall'));
            await after(0);
            expect(page() + s.text()).toContain(said);
            /* only a start known not to have happened gives the question back */
            expect(s.button('Uninstall') !== undefined).toBe(started === false);
            s.unmount();
        }
    });

    it('UNINSTALL-08: stopping, then stopped after two silent asks in a row, and only then this browser’s storage is cleared', async () => {
        vi.useFakeTimers();
        const { api, state } = fakeApi();
        const s = render(
            <UninstallBody view={view({ certificates: true })} error={null} api={api} />,
        );
        s.click(s.button('Uninstall GameSlate'));
        s.click(s.button('Uninstall'));
        await after(0);
        expect(page()).toContain('Uninstalling GameSlate: it is stopping.');
        await after(POLL_MS * 3);
        expect(page()).toContain('it is stopping.');
        /* one dropped ask isn't a stop */
        state.answers = false;
        await after(POLL_MS);
        expect(page()).toContain('it is stopping.');
        expect(state.cleared).toBe(0);
        await after(POLL_MS);
        expect(page()).toContain(
            'GameSlate has stopped, and its uninstaller is removing it. You can close this tab.',
        );
        expect(page()).toContain(
            'Your GameSlate data is kept: installing GameSlate again picks it up.',
        );
        expect(page()).toContain(
            'On each iPhone or iPad you set up, remove the GameSlate profile: Settings → General → VPN & Device Management → GameSlate → Remove.',
        );
        expect(page()).toContain(
            "This page's settings and AI key are cleared from this browser. If you also opened GameSlate at another address on this PC (127.0.0.1 rather than localhost)",
        );
        expect(state.cleared).toBe(1);
    });

    it('UNINSTALL-08: one dropped ask between answers doesn’t count toward a stop', async () => {
        vi.useFakeTimers();
        const { api, state } = fakeApi();
        const s = render(<UninstallBody view={view()} error={null} api={api} />);
        s.click(s.button('Uninstall GameSlate'));
        s.click(s.button('Uninstall'));
        await after(0);
        for (const answers of [false, true, false, true]) {
            state.answers = answers;
            await after(POLL_MS);
        }
        expect(page()).toContain('it is stopping.');
    });

    it('UNINSTALL-08: still answering after 60 s says the uninstall didn’t stop it, offers no retry, and clears nothing', async () => {
        vi.useFakeTimers();
        const { api, state, posts } = fakeApi();
        const s = render(<UninstallBody view={view()} error={null} api={api} />);
        s.click(s.button('Uninstall GameSlate'));
        s.click(s.button('Uninstall'));
        await after(0);
        await after(STILL_RUNNING_AFTER_MS - POLL_MS);
        expect(page()).toContain('it is stopping.');
        await after(POLL_MS);
        expect(page()).toContain(
            "GameSlate is still running: the uninstall didn't stop it. Quit GameSlate from its tray icon, then uninstall it from Windows' Settings → Apps → Installed apps → GameSlate.",
        );
        expect(s.button('Uninstall')).toBeUndefined();
        expect(posts).toHaveLength(1);
        expect(state.cleared).toBe(0);
    });

    it('UNINSTALL-08: the 60 s is kept on the clock, however slow each ask is', async () => {
        vi.useFakeTimers();
        const { api, state } = fakeApi();
        state.pingMs = 9 * POLL_MS;
        const s = render(<UninstallBody view={view()} error={null} api={api} />);
        s.click(s.button('Uninstall GameSlate'));
        s.click(s.button('Uninstall'));
        await after(0);
        /* six asks of 10 s each: counted as asks it would be 6 s */
        await after(STILL_RUNNING_AFTER_MS - POLL_MS);
        expect(page()).toContain('it is stopping.');
        await after(2 * 10 * POLL_MS);
        expect(page()).toContain("GameSlate is still running: the uninstall didn't stop it.");
    });

    it('UNINSTALL-05, SETTINGS-425: a start that failed or was refused is said in the page’s words, and the popup is back with the choice kept', async () => {
        for (const [answer, said] of [
            [
                { kind: 'failed', reason: 'not-found' },
                "GameSlate's uninstaller isn't in its folder.",
            ],
            [
                { kind: 'failed', reason: 'refused' },
                "Windows didn't let GameSlate start its uninstaller.",
            ],
            [
                { kind: 'failed', reason: 'failed' },
                "GameSlate's uninstaller didn't start: GameSlate.log says why.",
            ],
            [
                { kind: 'refused', error: 'GameSlate is stopping' },
                'The PC refused: GameSlate is stopping.',
            ],
        ] as const) {
            const { api, state } = fakeApi(answer);
            const s = render(<UninstallBody view={view()} error={null} api={api} />);
            s.click(s.button('Uninstall GameSlate'));
            s.click(s.button(KEEP));
            s.click(s.button('Uninstall'));
            await act(async () => {
                await Promise.resolve();
            });
            expect(s.text()).toContain(said);
            expect(s.button('Uninstall')).toBeDefined();
            /* the choice made before the start is the one shown again */
            expect(s.text()).toContain('your notes and pins, map builds, settings and logs (in');
            expect(state.cleared).toBe(0);
            s.unmount();
        }
    });

    it('UNINSTALL-05: a page loaded after this run started an uninstall only says so', () => {
        const s = render(
            <UninstallBody view={view({ started: true })} error={null} api={fakeApi().api} />,
        );
        s.click(s.button('Uninstall GameSlate'));
        expect(s.text()).toContain('An uninstall was already started.');
        expect(notice(s)).toEqual(['Close']);
    });

    it('UNINSTALL-03: sizes read as the player reads them', () => {
        expect(formatBytes(0)).toBe('0 bytes');
        expect(formatBytes(1536)).toBe('1.5 KB');
        expect(formatBytes(250 * 1024 * 1024)).toBe('250 MB');
        expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.5 GB');
    });
});

describe('browserUninstallApi', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('UNINSTALL-04: posts the choice as JSON and reads the answer through its schema', async () => {
        const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
        vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
            calls.push({ url, init });
            return Promise.resolve(
                new Response(JSON.stringify({ kind: 'started' }), { status: 202 }),
            );
        });
        expect(await browserUninstallApi.post(false)).toEqual({ kind: 'started' });
        expect(calls).toHaveLength(1);
        expect(calls[0]?.url).toBe('/api/uninstall');
        expect(calls[0]?.init?.method).toBe('POST');
        expect(new Headers(calls[0]?.init?.headers).get('content-type')).toBe('application/json');
        expect(calls[0]?.init?.body).toBe('{"keepData":false}');
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>', { status: 502 })));
        await expect(browserUninstallApi.post(true)).rejects.toThrow();
    });

    it('UNINSTALL-08: an ask is answered by any reply, and not by a failure or a timeout', async () => {
        const urls: string[] = [];
        vi.stubGlobal('fetch', (url: string) => {
            urls.push(url);
            return Promise.resolve(new Response('nope', { status: 503 }));
        });
        expect(await browserUninstallApi.ping()).toBe(true);
        expect(urls).toEqual(['/healthz']);
        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
        expect(await browserUninstallApi.ping()).toBe(false);
        /* an ask that never comes back is aborted by its own timeout (jsdom's timeout signal
         * doesn't run on fake timers: the one made is fired by hand) */
        const timeout = new AbortController();
        const made = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
        vi.stubGlobal(
            'fetch',
            (_url: string, init?: RequestInit) =>
                new Promise((_resolve, reject) =>
                    init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
                ),
        );
        const asked = browserUninstallApi.ping();
        expect(made).toHaveBeenCalledWith(ASK_TIMEOUT_MS);
        timeout.abort();
        expect(await asked).toBe(false);
        made.mockRestore();
    });

    it('UNINSTALL-08: after a lost answer, asks whether this run started an uninstall', async () => {
        const answer = (body: unknown, status = 200) =>
            vi.stubGlobal('fetch', () =>
                Promise.resolve(new Response(JSON.stringify(body), { status })),
            );
        answer(view({ started: true }));
        expect(await browserUninstallApi.started()).toBe(true);
        answer(view({ started: false }));
        expect(await browserUninstallApi.started()).toBe(false);
        answer({ here: false });
        expect(await browserUninstallApi.started()).toBeNull();
        answer({ kind: 'refused', error: 'x' }, 500);
        expect(await browserUninstallApi.started()).toBeNull();
        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
        expect(await browserUninstallApi.started()).toBeNull();
    });
});
