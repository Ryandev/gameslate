import { z } from 'zod';
import { downloads, type Download, type FileSizes } from './downloads.js';
import { engineBridge } from './engineBridge.js';
import { loadSteps, shownSteps, type LoadSteps } from './loadSteps.js';

/*
 * The demo on the site's front page (docs/specs/site.md, SITE-25): the page draws a television and
 * a tablet, and this page, in a frame over them (`demo/?stage`), puts the game's screen and the app
 * where it is told. Nothing else of the demo page shows. The two talk by messages, each taking only
 * the other's window on its own origin: where to sit comes in; how far the loading is, and which
 * of the two has the keyboard, goes out.
 */

const Rect = z.object({
    left: z.number().finite(),
    top: z.number().finite(),
    width: z.number().finite().min(0),
    height: z.number().finite().min(0),
});
const LayoutSchema = z.object({
    type: z.literal('gameslate-stage:layout'),
    game: Rect,
    app: Rect,
});
export type StageLayout = z.infer<typeof LayoutSchema>;

/** What the page around it is told of the loading, for its two progress lines. */
export interface StageLoading {
    type: 'gameslate-stage:loading';
    loaded: number;
    total: number;
    game: 'getting' | 'starting' | 'running' | 'failed';
    app: 'opening' | 'waiting' | 'drawing' | 'ready' | 'stopped' | 'failed';
}

export const isStage = (search: string): boolean => new URLSearchParams(search).has('stage');

/** The layout `ev` carries when it is the page around this one that sent it; else `undefined`. */
export function layoutFrom(
    ev: { origin: string; source: unknown; data: unknown },
    parent: unknown,
    origin: string,
): StageLayout | undefined {
    if (ev.origin !== origin || ev.source !== parent) return undefined;
    const parsed = LayoutSchema.safeParse(ev.data);
    return parsed.success ? parsed.data : undefined;
}

function gameState(s: LoadSteps): StageLoading['game'] {
    const steps = [s.engineFiles, s.gameFiles, s.engine];
    if (steps.includes('failed') || s.engine === 'skipped') return 'failed';
    if (s.engine === 'done') return 'running';
    return s.engineFiles === 'done' && s.gameFiles === 'done' ? 'starting' : 'getting';
}

function appState(s: LoadSteps, game: StageLoading['game']): StageLoading['app'] {
    if (s.sandbox === 'failed') return 'failed';
    /* the reading stopped: the app would show an old place while the game goes on */
    if (s.live === 'failed') return 'stopped';
    /* the app shows its own word for a map that could not be drawn */
    if (s.map === 'done' || s.map === 'failed') return s.live === 'working' ? 'waiting' : 'ready';
    if (game !== 'running' && game !== 'failed')
        return s.sandbox === 'done' ? 'waiting' : 'opening';
    return 'drawing';
}

/** The loading in the front page's words: every file the page reads counts towards the total. */
export function stageLoading(
    steps: LoadSteps,
    all: Readonly<Record<string, Download>>,
    sizes: FileSizes,
): StageLoading {
    const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);
    const game = gameState(steps);
    return {
        type: 'gameslate-stage:loading',
        loaded: sum(Object.values(all).map(d => d.loaded)),
        total: sum(Object.values(sizes)),
        game,
        app: appState(steps, game),
    };
}

function place(root: HTMLElement, name: 'game' | 'app', r: StageLayout['game']): void {
    for (const side of ['left', 'top', 'width', 'height'] as const)
        root.style.setProperty(`--${name}-${side}`, `${r[side]}px`);
}

/** Puts the page on the stage and reports from it, for as long as the page lives. */
export function startStage(sizes: FileSizes, win: Window = window): void {
    const { origin } = win.location;
    const root = win.document.documentElement;
    root.dataset.stage = 'loading';
    const tell = (message: object): void => win.parent.postMessage(message, origin);
    const report = (): void => {
        const steps = shownSteps(loadSteps.get(), engineBridge.status());
        const now = stageLoading(steps, downloads.get(), sizes);
        root.dataset.game = now.game;
        root.dataset.app = now.app;
        tell(now);
    };
    win.addEventListener('message', ev => {
        const layout = layoutFrom(ev, win.parent, origin);
        if (!layout) return;
        place(root, 'game', layout.game);
        place(root, 'app', layout.app);
        root.dataset.stage = 'placed';
    });
    /* a press on the app takes the keyboard off the game, whose frame says so by itself */
    win.document
        .getElementById('app')
        ?.addEventListener('pointerdown', () =>
            tell({ type: 'gameslate-stage:using', what: 'app' }),
        );
    /* it reports for as long as the page lives, so nothing ever stops listening */
    for (const source of [loadSteps, downloads, engineBridge]) void source.subscribe(report);
    tell({ type: 'gameslate-stage:here' });
    report();
}

/** Says the game has the keyboard, to the page around this one. */
export const tellGameHasKeys = (win: Window = window): void =>
    win.parent.postMessage({ type: 'gameslate-stage:using', what: 'game' }, win.location.origin);
