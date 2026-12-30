import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isKeptName } from './given-name.js';
import { writePrivateJson } from './private-file.js';

/*
 * The names typed for paired devices, by device id (docs/specs/pairing.md, PAIRING-139), in a file of
 * their own: `pairing.json` is read strictly, so a GameSlate from before typed names would refuse to
 * start over a field it doesn't know. That one never opens this file.
 */

const FILE = 'device-names.json';
const NamesFileSchema = z.record(z.string(), z.unknown());

/* A name is only a label: a file that can't be read, or an entry put in by hand that breaks the rule,
 * is no reason to unpair a device or stop the start. The log says so, and never a name (PAIRING-140) */
function readNames(file: string): Map<string, string> {
    let json: unknown;
    try {
        json = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        /* Recovered: no file is no name typed yet; any other failure is said, and the devices read as
         * GameSlate guessed them */
        if (!(e instanceof Error && 'code' in e && e.code === 'ENOENT')) sayUnreadable();
        return new Map();
    }
    const parsed = NamesFileSchema.safeParse(json);
    if (!parsed.success) {
        sayUnreadable();
        return new Map();
    }
    return new Map(
        Object.entries(parsed.data).flatMap(([id, name]): [string, string][] =>
            typeof name === 'string' && isKeptName(name) ? [[id, name]] : [],
        ),
    );
}

const sayUnreadable = () =>
    console.warn(`pairing: ${FILE} can't be read, so devices show as GameSlate guessed them.`);

export class DeviceNames {
    private names: Map<string, string>;
    private readonly file: string;

    constructor(configDir: string) {
        this.file = path.join(configDir, FILE);
        this.names = readNames(this.file);
    }

    find(id: string): string | undefined {
        return this.names.get(id);
    }

    /** Names a device, or takes its name away (null). A file that can't be written throws and changes
     * nothing. */
    set(id: string, name: string | null): void {
        const next = new Map(this.names);
        if (name === null) next.delete(id);
        else next.set(id, name);
        this.keep(next);
    }

    /** Forgets the names of devices that are gone. It never throws: the devices are gone already, and
     * a name that couldn't be taken out of the file goes at the next start. */
    keepOnly(paired: { has: (id: string) => boolean }): void {
        const next = new Map([...this.names].filter(([id]) => paired.has(id)));
        if (next.size === this.names.size) return;
        try {
            this.keep(next);
        } catch {
            /* Recovered: forgotten here at once, and tried again at the next start (above) */
            this.names = next;
            console.warn(`pairing: a removed device's name couldn't be taken out of ${FILE}.`);
        }
    }

    private keep(next: Map<string, string>): void {
        if (next.size === 0) fs.rmSync(this.file, { force: true });
        else writePrivateJson(this.file, Object.fromEntries(next));
        this.names = next;
    }
}
