import type { UpdaterView } from '@mabelguide/sdk';

/*
 * What Settings → Updates needs of an updater (update-routes.ts). Windows' own (updater.ts) fetches and
 * hands over a build; Linux' (linux-updates.ts) looks, and asks the unit outside Mabel's sandbox.
 */
export interface SettingsUpdater {
    /** what the page shows */
    view(): UpdaterView;
    /** why updates can't be used at all, or null */
    refusedWhy(): string | null;
    /** the Updates switch */
    setOn(on: boolean): void;
    /** Check now */
    checkNow(): Promise<void>;
    /** Install now */
    installNow(): Promise<void>;
    /** yes to one release that asks for more than the last */
    accept(manifestSha256: string): Promise<void>;
}
