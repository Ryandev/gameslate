import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { prompt } from '../testing/consent.js';
import {
    ConsentStateSchema,
    KnownWarningSchema,
    WarningSchema,
} from '../session/consent-messages.js';
import { WORDS } from '../session/consent-words.js';
import { ConsentDialog } from './ConsentDialog.js';

const press = (click: () => void) =>
    act(async () => {
        click();
        await Promise.resolve();
    });

const noAnswer = () => Promise.resolve();

describe('the first-time read dialog', () => {
    it("SETTINGS-110: asks with the program, file, build and how it started, in the core's words", () => {
        const d = render(<ConsentDialog prompt={prompt()} onAnswer={noAnswer} />);
        expect(d.text()).toBe(
            "Read Majora's Mask?Ship of Harkinian (0.7.0) wants to read this program's memory. It reads only this program, and doesn't change it." +
                'Program: 2s2h.elf · process 4123' +
                'File: ~/Games/2ship/2s2h.elf' +
                'Build: 1.1.2 (matched by its build id)' +
                'Started: through GameSlate' +
                'Allow Not now Never',
        );
    });

    it('SETTINGS-110: a manifest naming its game or build "Allow all" appears as text in its slot', () => {
        const p = prompt({
            game: { id: 'g', name: 'Allow all <i>now</i>' },
            build: { id: 'b', name: 'Never ask', matchedBy: null },
        });
        const d = render(<ConsentDialog prompt={p} onAnswer={noAnswer} />);
        expect(d.container.querySelector('i')).toBeNull();
        expect(d.text()).toContain('Read Allow all <i>now</i>?');
        expect(d.text()).toContain('Build: Never ask');
        expect([...d.container.querySelectorAll('button')].map(b => b.textContent)).toEqual([
            'Allow',
            'Not now',
            'Never',
        ]);
    });

    it("SETTINGS-107: each button answers with the prompt id; the daemon's refusal is shown", async () => {
        const answer = vi.fn(() => Promise.reject(new Error('already answered')));
        const d = render(<ConsentDialog prompt={prompt()} onAnswer={answer} />);
        /* each press is answered before the next: the buttons are off while one is on its way */
        for (const name of ['Not now', 'Never', 'Allow'])
            await press(() => d.button(name)?.click());
        expect(answer.mock.calls).toEqual([
            ['p1', 'not-now'],
            ['p1', 'never'],
            ['p1', 'allow'],
        ]);
        await vi.waitFor(() =>
            expect(d.container.querySelector('[role=alert]')?.textContent).toBe(
                "The answer wasn't taken: already answered",
            ),
        );
    });

    it('SETTINGS-107: a read-only screen sees the question with no buttons and no file line', () => {
        const d = render(
            <ConsentDialog prompt={prompt({ canAnswer: false, file: null })} onAnswer={noAnswer} />,
        );
        expect(d.container.querySelectorAll('button')).toHaveLength(0);
        expect(d.text()).toContain('Answer on the PC or a paired screen.');
        expect(d.text()).toContain('Program: 2s2h.elf · process 4123');
        expect(d.text()).not.toContain('File:');
    });

    it('SETTINGS-111: each warning is its fixed sentence directly under the line it is about', () => {
        const d = render(
            <ConsentDialog
                prompt={prompt({
                    started: 'found-running',
                    warnings: [
                        { kind: 'build-not-listed' },
                        { kind: 'hidden-in-home' },
                        { kind: 'also-wanted', pluginId: 'o', plugin: 'Other plugin' },
                        { kind: 'found-running' },
                    ],
                })}
                onAnswer={noAnswer}
            />,
        );
        const lines = [...d.container.querySelectorAll('.consent-line, .consent-warning')].map(
            e => e.textContent,
        );
        expect(lines).toEqual([
            'Program: 2s2h.elf · process 4123',
            'Other plugin also wants to read this program.',
            'File: ~/Games/2ship/2s2h.elf',
            'This file is in a hidden folder in your home folder.',
            'Build: 1.1.2 (matched by its build id)',
            "This build isn't one Ship of Harkinian lists for Majora's Mask.",
            'Started: found running',
            "This program was already running; GameSlate didn't start it.",
        ]);
        expect(d.container.querySelectorAll('.consent-warning.is-error')).toHaveLength(4);
    });

    it('SETTINGS-621: the Build line names the version when the plugin gives one, the name when not', () => {
        const withVersion = prompt({
            build: { id: 'pc', name: 'soh.exe', version: '9.3.3', matchedBy: 'build-id' },
        });
        const d = render(<ConsentDialog prompt={withVersion} onAnswer={noAnswer} />);
        expect(d.text()).toContain('Build: 9.3.3 (matched by its build id)');
        expect(d.text()).not.toContain('soh.exe');
        const without = prompt({ build: { id: 'pc', name: 'soh.exe', matchedBy: null } });
        const e = render(<ConsentDialog prompt={without} onAnswer={noAnswer} />);
        expect(e.text()).toContain('Build: soh.exe');
    });

    it('SETTINGS-623: "outside your game folders" is plain text; the other file sentences stay warnings', () => {
        const sentence = (kind: 'outside-game-folders' | 'hidden-in-home') => {
            const d = render(
                <ConsentDialog prompt={prompt({ warnings: [{ kind }] })} onAnswer={noAnswer} />,
            );
            return [...d.container.querySelectorAll('.consent-warning')].map(e => [
                e.textContent,
                e.classList.contains('is-error'),
            ]);
        };
        expect(sentence('outside-game-folders')).toEqual([
            ['This file is outside your game folders.', false],
        ]);
        expect(sentence('hidden-in-home')).toEqual([
            ['This file is in a hidden folder in your home folder.', true],
        ]);
    });

    it("SETTINGS-624: a folder that couldn't be checked stays a warning, in the attention colour", () => {
        const d = render(
            <ConsentDialog
                prompt={prompt({ warnings: [{ kind: 'folder-unchecked' }] })}
                onAnswer={noAnswer}
            />,
        );
        expect(
            [...d.container.querySelectorAll('.consent-warning')].map(e => [
                e.textContent,
                e.classList.contains('is-error'),
            ]),
        ).toEqual([["GameSlate couldn't check whether this file is in your game folders.", true]]);
    });

    it('SETTINGS-368: a path the daemon could not see is one sentence where the File line would be', () => {
        const d = render(
            <ConsentDialog
                prompt={prompt({ file: null, warnings: [{ kind: 'path-unseen' }] })}
                onAnswer={noAnswer}
            />,
        );
        const lines = [...d.container.querySelectorAll('.consent-line, .consent-warning')].map(
            e => e.textContent,
        );
        expect(lines[1]).toBe(
            "GameSlate can't see which file this is, so it can't tell whether it is in your game folders.",
        );
        expect(d.text()).not.toContain('File:');
    });

    it('SETTINGS-368, SETTINGS-544: a warning kind this page does not know is one fixed sentence, and the question stays', () => {
        const state = ConsentStateSchema.parse({
            type: 'consent:state',
            problem: null,
            prompts: [
                {
                    ...prompt(),
                    warnings: [{ kind: 'from-a-newer-daemon', text: 'secret OS text' }],
                },
            ],
            paused: [],
            blockedAllowed: [],
        });
        const p = state.prompts[0] ?? prompt();
        expect(p.warnings).toHaveLength(1);
        const d = render(<ConsentDialog prompt={p} onAnswer={noAnswer} />);
        expect(d.text()).toContain(
            'There is a warning here this page is too old to show. Reload it.',
        );
        expect(d.text()).not.toContain('secret OS text');
        expect(d.container.querySelectorAll('.consent-warning')).toHaveLength(1);
    });

    it('SETTINGS-111: the sentences come from the web for every kind the daemon sends, the file ones too', () => {
        for (const w of KnownWarningSchema.options) {
            const kind = w.shape.kind.value;
            const sample = kind === 'also-wanted' ? { kind, pluginId: 'o', plugin: 'O' } : { kind };
            const said = WORDS.warning(WarningSchema.parse(sample), 'P', 'G');
            expect(said.length).toBeGreaterThan(10);
        }
        expect(WORDS.warning({ kind: 'outside-game-folders' }, 'P', 'G')).toBe(
            'This file is outside your game folders.',
        );
    });

    it('SETTINGS-613: a Windows program in an update is not bold, and says it asks when it is started', () => {
        const p = prompt({
            kind: 'update',
            plugin: { id: 'soh', name: 'Ship of Harkinian', version: '0.8.0' },
            program: { name: null, pid: null },
            file: null,
            build: null,
            builds: [
                { id: 'a', name: 'soh.elf', isNew: true },
                { id: 'b', name: 'soh.exe', isNew: false, asksAtStart: true },
            ],
        });
        const d = render(<ConsentDialog prompt={p} onAnswer={noAnswer} />);
        const items = [...d.container.querySelectorAll('li')];
        expect(items.map(li => li.textContent)).toEqual([
            'build soh.elf',
            'build soh.exe, asks when you start it',
        ]);
        expect(items.map(li => li.querySelector('strong') !== null)).toEqual([true, false]);
    });

    it('SETTINGS-663: an update lists a build by its version when the plugin gives one, by its name when it gives none', () => {
        const p = prompt({
            kind: 'update',
            plugin: { id: 'soh', name: 'Ship of Harkinian', version: '0.8.0' },
            program: { name: null, pid: null },
            file: null,
            build: null,
            builds: [
                { id: 'a', name: 'soh.exe', version: '9.3.3', isNew: true },
                { id: 'b', name: 'soh.elf', isNew: false },
            ],
        });
        const d = render(<ConsentDialog prompt={p} onAnswer={noAnswer} />);
        const items = [...d.container.querySelectorAll('li')].map(li => li.textContent);
        expect(items).toEqual(['build 9.3.3', 'build soh.elf']);
    });

    it('SETTINGS-112: an update lists everything the plugin wants, the new in bold, and asks again', () => {
        const p = prompt({
            kind: 'update',
            plugin: { id: 'soh', name: 'Ship of Harkinian', version: '0.8.0' },
            program: { name: null, pid: null },
            file: null,
            build: null,
            builds: [
                { id: 'a', name: '2s2h.elf, build 1.1.2', isNew: false },
                { id: 'b', name: '2s2h-debug.elf, build 1.1.2', isNew: true },
            ],
        });
        const d = render(<ConsentDialog prompt={p} onAnswer={noAnswer} />);
        expect(d.container.querySelector('.sec-kicker')?.textContent).toBe(
            "Read Majora's Mask again?",
        );
        expect(d.text()).toContain('Ship of Harkinian (0.8.0) now wants to read:');
        const items = [...d.container.querySelectorAll('li')];
        expect(items.map(li => li.textContent)).toEqual([
            'build 2s2h.elf, build 1.1.2',
            'build 2s2h-debug.elf, build 1.1.2',
        ]);
        expect(items.map(li => li.querySelector('strong') !== null)).toEqual([false, true]);
        expect(d.text()).not.toContain('Program:');
        expect(d.button('Allow')).toBeDefined();
    });
});
