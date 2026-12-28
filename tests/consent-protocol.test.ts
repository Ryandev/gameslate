import { describe, expect, it } from 'vitest';
import {
    ConsentAnswersSchema as DaemonAnswers,
    ConsentForgetSchema as DaemonForget,
    ConsentAnswerSchema as DaemonAnswer,
    ConsentStateSchema as DaemonState,
    WarningSchema as DaemonWarning,
} from '../packages/daemon/src/attach/consent-messages.js';
import {
    ConsentAnswersSchema as WebAnswers,
    ConsentForgetSchema as WebForget,
    ConsentAnswerSchema as WebAnswer,
    ConsentStateSchema as WebState,
    KnownWarningSchema as WebKnownWarning,
} from '../packages/web/src/session/consent-messages.js';

/* The web keeps a copy of the daemon's prompt messages (the sdk, published to npm, carries
 * neither): the same sample must read the same in both, and a field one lacks fails here. */
const sample = {
    type: 'consent:state',
    problem: 'x',
    prompts: [
        {
            promptId: 'p1',
            kind: 'first',
            game: { id: 'g', name: 'Game' },
            plugin: { id: 'a', name: 'Plugin', version: '1.0.0' },
            program: { name: '2s2h.elf', pid: 4123 },
            file: '~/Games/2s2h.elf',
            build: { id: 'b1', name: 'One', version: '1.2.3', matchedBy: 'build-id' },
            started: 'found-running',
            warnings: [
                { kind: 'build-not-listed' },
                { kind: 'outside-game-folders' },
                { kind: 'hidden-in-home' },
                { kind: 'path-unseen' },
                { kind: 'folder-unchecked' },
                { kind: 'also-wanted', pluginId: 'b', plugin: 'Other' },
                { kind: 'found-running' },
            ],
            builds: [{ id: 'b1', name: 'One', isNew: true }],
            canAnswer: true,
        },
    ],
    paused: [
        {
            pauseId: 'u1',
            notNow: false,
            game: { id: 'g', name: 'Game' },
            plugin: { id: 'a', name: 'Plugin' },
        },
    ],
    blockedAllowed: [{ game: { id: 'g', name: 'Game' }, plugin: { id: 'a', name: 'Plugin' } }],
    waiting: [{ game: { id: 'g', name: 'Game' }, plugin: { id: 'a', name: 'Plugin' } }],
    reading: [{ game: { id: 'g', name: 'Game' }, plugin: { id: 'a', name: 'Plugin' } }],
};

describe('the first-time prompt protocol, daemon and web', () => {
    it('the web reads exactly what the daemon says, and the payload holds ids and kinds, no sentence', () => {
        const fromDaemon = DaemonState.parse(sample);
        expect(WebState.parse(fromDaemon)).toEqual(fromDaemon);
        expect(WebState.shape).toHaveProperty('blockedAllowed');
        expect(WebState.shape).toHaveProperty('waiting');
        expect(WebState.shape).toHaveProperty('reading');
        expect(Object.keys(WebState.shape).sort()).toEqual(Object.keys(DaemonState.shape).sort());
        expect(WebAnswer.parse({ promptId: 'p1', answer: 'not-now' })).toEqual(
            DaemonAnswer.parse({ promptId: 'p1', answer: 'not-now' }),
        );
        expect(() => WebAnswer.parse({ promptId: 'p1', answer: 'maybe' })).toThrow();
    });

    it('SETTINGS-543: the warning kinds the page knows are exactly the daemon’s', () => {
        const kinds = (options: readonly { shape: { kind: { value: string } } }[]) =>
            options.map(o => o.shape.kind.value).sort();
        const daemon = kinds(DaemonWarning.options);
        expect(daemon.length).toBeGreaterThan(0);
        expect(kinds(WebKnownWarning.options)).toEqual(daemon);
    });

    it('SETTINGS-175: a page left open over a rollback reads a state with no waiting list as none waiting', () => {
        const { waiting, reading, ...older } = DaemonState.parse(sample);
        expect(waiting).toHaveLength(1);
        expect(reading).toHaveLength(1);
        expect(WebState.parse(older).waiting).toEqual([]);
        expect(WebState.parse(older).reading).toEqual([]);
    });

    it('SETTINGS-119: the list of answers and the forget request read the same in both', () => {
        const list = {
            problem: 'x',
            answers: [
                {
                    game: { id: 'g', name: 'Game' },
                    plugin: { id: 'a', name: 'Plugin' },
                    answer: 'some',
                    offered: false,
                },
            ],
        };
        expect(WebAnswers.parse(DaemonAnswers.parse(list))).toEqual(list);
        expect(Object.keys(WebAnswers.shape)).toEqual(Object.keys(DaemonAnswers.shape));
        expect(WebForget.parse({ pluginId: 'a', gameId: 'g' })).toEqual(
            DaemonForget.parse({ pluginId: 'a', gameId: 'g' }),
        );
        expect(() => WebForget.parse({ pluginId: 'a' })).toThrow();
    });
});
