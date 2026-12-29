import { guard, guardNotNull, type MonoQuery } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { LoadedBuild } from '../elf.js';
import { MONO_LAYOUTS, type MonoLayout } from './mono-layouts.js';
import { MonoReader } from './mono-reader.js';
import { FakeMono } from './testing/fake-mono.js';
import { UNITY_LAYOUTS } from './unity-layouts.js';

const [first] = MONO_LAYOUTS;
const [engine] = UNITY_LAYOUTS;
guardNotNull(first, 'no Mono layout to test with');
const layout: MonoLayout = first;
guardNotNull(engine, 'no Unity layout to test with');

const QUERY: MonoQuery = { hero: { assembly: 'Game', name: 'Hero' } };

/* what a game says of its engine: the program's build id, and `UnityPlayer.so`'s where it has one */
function nativeOf(buildId: string | null, ...players: LoadedBuild[]) {
    const mono = new FakeMono(layout);
    mono.buildId = buildId;
    mono.cls(mono.assembly('Game'), { name: 'Hero' });
    const reader = new MonoReader(mono, { now: () => 0 });
    const ask = (build?: LoadedBuild) => {
        if (build) mono.modules.set('UnityPlayer.so', { base: 1n, build });
        return reader.find(QUERY);
    };
    const answers = players.length === 0 ? [ask()] : players.map(ask);
    return answers.map(a => (a.kind === 'found' ? a.native : a));
}

const known = { kind: 'known', offsets: engine.offsets };
const other = 'ab'.repeat(20);
const refused = (said: string) => ({
    kind: 'refused',
    reason: `GameSlate can't read where things are in this version of Unity (${said})`,
});
const id = (build: string): LoadedBuild => ({ kind: 'id', id: build });

describe("MONO-18: which engine's memory is known", () => {
    it('is told by the program when it holds the engine itself', () => {
        expect(nativeOf(engine.buildId)).toEqual([known]);
        expect(nativeOf(other)).toEqual([refused(`the program: build ${other}`)]);
        expect(nativeOf(null)).toEqual([refused('the program: no build id')]);
    });

    it('is told by UnityPlayer.so when there is one, whatever the program is', () => {
        expect(nativeOf(other, id(engine.buildId))).toEqual([known]);
        expect(nativeOf(engine.buildId, id(other))).toEqual([
            refused(`UnityPlayer.so: build ${other}`),
        ]);
        expect(nativeOf(engine.buildId, { kind: 'none' })).toEqual([
            refused('UnityPlayer.so: no build id'),
        ]);
    });

    it('MONO-28: is told by UnityPlayer.dll in a game under Proton, and named so', () => {
        const mono = new FakeMono(layout);
        mono.buildId = engine.buildId;
        mono.cls(mono.assembly('Game'), { name: 'Hero' });
        const ask = (build: LoadedBuild) => {
            mono.modules.set('UnityPlayer.dll', { base: 1n, build });
            const answer = new MonoReader(mono, { now: () => 0 }).find(QUERY);
            return answer.kind === 'found' ? answer.native : answer;
        };
        /* never the program's, though that one is known */
        expect(ask(id(other))).toEqual(refused(`UnityPlayer.dll: build ${other}`));
        expect(ask({ kind: 'unreadable' })).toEqual({
            kind: 'waiting',
            for: ['UnityPlayer.dll to be readable'],
        });
    });

    it('is waited for while UnityPlayer.so has not been mapped whole', () => {
        const [first, then] = nativeOf(other, { kind: 'unreadable' }, id(engine.buildId));
        expect(first).toEqual({ kind: 'waiting', for: ['UnityPlayer.so to be readable'] });
        expect(then).toEqual(known);
    });

    it('never holds back the classes of a game whose engine is not known', () => {
        const mono = new FakeMono(layout);
        mono.cls(mono.assembly('Game'), { name: 'Hero', fields: [{ name: 'health', offset: 24 }] });
        const answer = new MonoReader(mono, { now: () => 0 }).find({
            hero: { assembly: 'Game', name: 'Hero', fields: ['health'] },
        });
        guard(answer.kind === 'found', 'the class is there');
        expect(answer.classes.hero?.fields).toEqual({ health: 24 });
        expect(answer.native?.kind).toBe('refused');
    });
});
