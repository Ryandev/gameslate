import createDebug from 'debug';
import { z } from 'zod';
import { reloadIsHeld } from './reloadHold.js';

const debug = createDebug('gameslate:update');

/* SHELL-62..68: a page that comes back, or whose link comes back, asks the PC which web app it
 * serves and reloads itself once if that isn't the one it runs. */

export const APP_BUILD_PATH = '/api/app-build';
/** sessionStorage: the move this tab last reloaded for (the build it ran, and the build it went
 * for), so a page that is still the old build after its reload never reloads again, while a
 * page that has since moved to another build can be sent back to an earlier one (SHELL-66). */
export const RELOADED_FOR_KEY = 'gameslate.reloadedForBuild';
/** How often a reload that is held back looks again. */
const HELD_RETRY_MS = 1000;

const AppBuildSchema = z.object({ build: z.string().min(1) });

/** The built web app's own file names, sorted: what the PC's `index.html` and this page's
 * document both name, so the two are the same text exactly when the app is the same (SHELL-67).
 * Empty where there are no built files (the dev server). */
export function buildOfDocument(doc: Document): string {
    const names = new Set<string>();
    for (const el of doc.querySelectorAll('script[src], link[href]')) {
        const name = el.getAttribute('src') ?? el.getAttribute('href');
        if (name?.startsWith('/assets/')) names.add(name);
    }
    return [...names].sort().join(',');
}

/** What the PC serves now, or null when it can't be asked or its answer isn't one (SHELL-66). */
export async function askServedBuild(): Promise<string | null> {
    try {
        const res = await fetch(APP_BUILD_PATH, { cache: 'no-store' });
        if (!res.ok) return null;
        const parsed = AppBuildSchema.safeParse(await res.json());
        return parsed.success ? parsed.data.build : null;
    } catch (error) {
        /* Recovered: a PC that can't be reached or answers badly means the page can't tell, so it
         * stays as it is and asks again the next time it wakes. */
        debug('could not ask which app the PC serves: %o', error);
        return null;
    }
}

/** A text field the player is in the middle of: focused, with something typed (SHELL-65). */
export function typingInProgress(doc: Document): boolean {
    const el = doc.activeElement;
    if (el instanceof HTMLTextAreaElement) return el.value !== '';
    if (el instanceof HTMLInputElement) {
        return (
            ['text', 'search', 'url', 'email', 'password', 'number'].includes(el.type) &&
            el.value !== ''
        );
    }
    return false;
}

export interface AppUpdateDeps {
    /** the build this page runs; empty when it has no built files of its own */
    ownBuild: string;
    askServedBuild: () => Promise<string | null>;
    reload: () => void;
    /** something half done that a reload would take away */
    held: () => boolean;
    storage: Pick<Storage, 'getItem' | 'setItem'>;
}

const moveOf = (running: string, served: string): string => `${running}>${served}`;

/** Asks, and reloads when the PC serves another app than this one, never twice for one build. */
export function createAppUpdate(deps: AppUpdateDeps): { check: () => Promise<void> } {
    let waitingFor: string | null = null;
    const reloadWhenFree = (served: string): void => {
        if (deps.held()) {
            window.setTimeout(() => reloadWhenFree(served), HELD_RETRY_MS);
            return;
        }
        deps.storage.setItem(RELOADED_FOR_KEY, moveOf(deps.ownBuild, served));
        deps.reload();
    };
    const check = async (): Promise<void> => {
        if (deps.ownBuild === '' || waitingFor !== null) return;
        const served = await deps.askServedBuild();
        if (served === null || served === deps.ownBuild) return;
        if (deps.storage.getItem(RELOADED_FOR_KEY) === moveOf(deps.ownBuild, served)) return;
        waitingFor = served;
        reloadWhenFree(served);
    };
    return { check };
}

let pageUpdate: ReturnType<typeof createAppUpdate> | null = null;

/** The check for this page, made once from the document it loaded. */
export function checkPageApp(): void {
    pageUpdate ??= createAppUpdate({
        ownBuild: buildOfDocument(document),
        askServedBuild,
        reload: () => window.location.reload(),
        held: () => reloadIsHeld() || typingInProgress(document),
        storage: sessionStorage,
    });
    /* the check settles every outcome itself: a PC that can't be asked leaves the page as it is */
    void pageUpdate.check();
}
