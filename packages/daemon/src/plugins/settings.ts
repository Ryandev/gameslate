import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writePrivateFileOrThrow } from '../config/boundaries.js';
import { parserWords } from '../attach/reading-consents.js';

/*
 * The player's per-plugin feature switches (the cog's Plugins section), kept in
 * `<configDir>/plugins.json`, read at each use so a fix by hand takes effect at once. Every feature
 * is on unless switched off. The launch wrapper reads the same file, so a change reaches a game at
 * its next launch. An absent file is everything on (first run); one that can't be read or doesn't
 * parse reads as everything OFF and is never overwritten (SETTINGS-177).
 */

export const PLUGIN_FEATURES = ['live', 'assets'] as const;
export const PluginFeatureSchema = z.enum(PLUGIN_FEATURES);
export type PluginFeature = z.infer<typeof PluginFeatureSchema>;

const SettingsSchema = z.object({
    off: z.record(z.string(), z.array(PluginFeatureSchema)).default({}),
});
type Settings = z.infer<typeof SettingsSchema>;

const FILE = 'plugins.json';

/** Why every switch reads off while the file can't be used: one sentence for both faults. Which
 * fault, the path and the parser's text go to the log. */
export const SWITCHES_UNUSABLE =
    "Your plugin switches can't be read, so every plugin is off. Fix or remove plugins.json in GameSlate's config folder.";
export const SWITCHES_UNWRITABLE = "Can't save your plugin switches";

type Read =
    { kind: 'ok'; settings: Settings } | { kind: 'problem'; reason: string; detail: string };

export interface SwitchesSnapshot {
    problem(): string | null;
    isOn(pluginId: string, feature: PluginFeature): boolean;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function load(file: string): Read {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no file is the first run, everything on */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', settings: { off: {} } };
        return {
            kind: 'problem',
            reason: SWITCHES_UNUSABLE,
            detail: `can't be read: ${errorText(e)}`,
        };
    }
    let detail: string;
    try {
        const parsed = SettingsSchema.safeParse(JSON.parse(text));
        if (parsed.success) return { kind: 'ok', settings: parsed.data };
        const issue = parsed.error.issues[0];
        detail = issue ? `${issue.code} at ${issue.path.join('.') || 'the top'}` : 'invalid';
    } catch (e) {
        /* Reported: the file is damaged, which switches everything off and says why */
        detail = parserWords(e);
    }
    return { kind: 'problem', reason: SWITCHES_UNUSABLE, detail: `damaged: ${detail}` };
}

export class PluginSettings {
    private readonly file: string;
    /* the last problem logged: the file is read at every poll, the log says it once */
    private logged: string | null = null;

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void = line => console.error(`[gameslate] ${line}`),
    ) {
        this.file = path.join(configDir, FILE);
    }

    private read(): Read {
        const loaded = load(this.file);
        if (loaded.kind === 'ok') {
            this.logged = null;
            return loaded;
        }
        const line = `${loaded.reason} (${this.file}: ${loaded.detail})`;
        if (line !== this.logged) this.log(line);
        this.logged = line;
        return loaded;
    }

    /** One read of the file, answering every question of a pass from it: a pass over the games
     * can't see two versions of the file (SETTINGS-177). */
    snapshot(): SwitchesSnapshot {
        const now = this.read();
        return {
            problem: () => (now.kind === 'problem' ? now.reason : null),
            isOn: (pluginId, feature) =>
                now.kind === 'ok' && !(now.settings.off[pluginId] ?? []).includes(feature),
        };
    }

    /** Why every switch reads off (the file can't be used), or null. */
    problem(): string | null {
        return this.snapshot().problem();
    }

    isOn(pluginId: string, feature: PluginFeature): boolean {
        return this.snapshot().isOn(pluginId, feature);
    }

    /** Returns the reason the switch wasn't kept, or null. A damaged file is never replaced. */
    set(pluginId: string, feature: PluginFeature, on: boolean): string | null {
        const now = this.read();
        if (now.kind === 'problem') return now.reason;
        const off = new Set(now.settings.off[pluginId] ?? []);
        if (on) off.delete(feature);
        else off.add(feature);
        const next = { off: { ...now.settings.off, [pluginId]: [...off] } };
        try {
            writePrivateFileOrThrow(
                this.configDir,
                this.file,
                `${JSON.stringify(next, null, 2)}\n`,
            );
        } catch (e) {
            /* Reported: a switch that wasn't kept is said, never shown as kept */
            this.log(`${SWITCHES_UNWRITABLE} (${this.file}: ${errorText(e)})`);
            return SWITCHES_UNWRITABLE;
        }
        return null;
    }
}
