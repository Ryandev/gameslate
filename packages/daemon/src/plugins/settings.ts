import path from 'node:path';
import { z } from 'zod';
import { readPersistedJson, writePrivateFile } from '../config/boundaries.js';

/*
 * The player's per-plugin feature switches (the cog's Plugins section), kept in
 * `<configDir>/plugins.json`. Every feature is on unless switched off. The launch wrapper reads the
 * same file, so a change reaches a game at its next launch.
 */

export const PLUGIN_FEATURES = ['live', 'assets'] as const;
export const PluginFeatureSchema = z.enum(PLUGIN_FEATURES);
export type PluginFeature = z.infer<typeof PluginFeatureSchema>;

const SettingsSchema = z.object({
    off: z.record(z.string(), z.array(PluginFeatureSchema)).default({}),
});
type Settings = z.infer<typeof SettingsSchema>;

const FILE = 'plugins.json';

export class PluginSettings {
    private settings: Settings;
    private readonly file: string;

    /* An absent or corrupt file means everything on: the cog shows every switch, so nothing is
     * silently off. */
    constructor(private readonly configDir: string) {
        this.file = path.join(configDir, FILE);
        this.settings = readPersistedJson(this.file, SettingsSchema) ?? { off: {} };
    }

    isOn(pluginId: string, feature: PluginFeature): boolean {
        return !(this.settings.off[pluginId] ?? []).includes(feature);
    }

    set(pluginId: string, feature: PluginFeature, on: boolean): void {
        const off = new Set(this.settings.off[pluginId] ?? []);
        if (on) off.delete(feature);
        else off.add(feature);
        this.settings = { off: { ...this.settings.off, [pluginId]: [...off] } };
        writePrivateFile(this.configDir, this.file, `${JSON.stringify(this.settings, null, 2)}\n`);
    }
}
