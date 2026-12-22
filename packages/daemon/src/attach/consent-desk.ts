import type { PluginManifest } from '@gameslate/sdk';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { CONSENT_MESSAGE_TYPE, type ConsentPrompt, type ConsentState } from './consent-messages.js';
import { decide, addedPrograms, type Decision } from './consent-decision.js';
import { factsOf, shownText, type Facts } from './consent-facts.js';
import { firstPrompt, slotsOf, updatePrompt, type Attach } from './consent-view.js';
import type { ConsentAnswer, ConsentEntry, ReadingConsents } from './reading-consents.js';
import type { ReadingBlocks } from './reading-blocks.js';

/*
 * The first-time read prompt, as the daemon holds it (docs/specs/settings.md, SETTINGS-107..113,
 * 117): which program a plugin asks to read, the question screens are shown, the first answer, and
 * what that makes of reading. The question lives in memory only: it is lost at restart and asked
 * again at the next attach (SETTINGS-109). Readers ask `mayRead`; nothing here reads memory.
 */

/** Which pause the "paused" state covers (SETTINGS-113; the maintainer's pick is not confirmed):
 * the game's live reading and its map builds, for that plugin only. Widen it here. */
export const PAUSE_SCOPE = { liveReading: true, mapBuilds: true } as const;

export type { Attach };
export type PromptAnswer = 'allow' | 'not-now' | 'never';

/** A screen the desk talks to: what it may do is fixed for its socket's life (SETTINGS-77). */
export interface ConsentScreen {
    readonly canChange: boolean;
    send(text: string): void;
}

export interface ConsentDeskDeps {
    consents: Pick<ReadingConsents, 'now' | 'record' | 'forget'>;
    blocks: Pick<ReadingBlocks, 'now'>;
    /** the loaded plugins, or null before they are (nothing is read then) */
    plugins: () => readonly { manifest: PluginManifest }[] | null;
    pc: () => PcGameFolders | null;
    /** the program's real path, from the daemon's own look at the process */
    exePathOf: (pid: number) => string | null;
    /** the PC's journal: never the problem log */
    log: (line: string) => void;
    /** says why a running game isn't read, where the screens show that (SETTINGS-75) */
    say: (notice: string) => void;
    /** a program is read from now on / no longer */
    readable: (attach: Attach) => void;
    unreadable: (gameId: string) => void;
}

interface Session {
    attach: Attach;
    facts: Facts | null;
    promptId: string | null;
    notNowFirst: boolean;
    answeredNoBuild: boolean;
    journaled: boolean;
    last: Decision['kind'] | null;
}

interface Pause {
    pauseId: string;
    added: string;
    notNow: boolean;
}

const BUILD_ID = /^[A-Za-z0-9._-]{1,128}$/;

export class ConsentDesk {
    private readonly sessions = new Map<string, Session>();
    private readonly pauses = new Map<string, Pause>();
    /* each screen, and whether what it was last sent said anything: a screen with nothing to be told
     * is sent nothing, so an app that doesn't know these messages is never sent one */
    private readonly screens = new Map<ConsentScreen, boolean>();
    private nextId = 1;

    constructor(private readonly deps: ConsentDeskDeps) {}

    /* ---- what readers ask ---- */

    /** A reader matched a program for a game: nothing is read until the decision says so. */
    attached(attach: Attach): Decision {
        const found = this.find(attach.gameId);
        const session: Session = {
            attach,
            facts: null,
            promptId: null,
            notNowFirst: false,
            answeredNoBuild: false,
            journaled: false,
            last: null,
        };
        if (found) {
            const pc = this.deps.pc();
            const exe = attach.pid === null ? null : this.deps.exePathOf(attach.pid);
            const others = (this.deps.plugins() ?? []).map(p => p.manifest);
            session.facts = pc
                ? factsOf({
                      owner: found.owner,
                      game: found.game,
                      buildId: attach.buildId,
                      exePath: exe,
                      started: attach.started,
                      others,
                      pc,
                  })
                : null;
        }
        this.sessions.set(attach.gameId, session);
        return this.settle(session);
    }

    /** A launch wrapper opened a game (`bridge:reading`): the program is asked about. */
    fromWrapper(msg: { gameId: string; program: string; pid: number; buildId: string | null }) {
        return this.attached({ ...msg, started: 'through-gameslate' });
    }

    /** Whether the game's state may be taken now (SETTINGS-107, 113, 117). A state with no attach
     * before it is asked about as a program no one named. */
    mayRead(gameId: string): boolean {
        let session = this.sessions.get(gameId);
        if (!session) {
            this.attached({
                gameId,
                program: null,
                pid: null,
                buildId: null,
                started: 'through-gameslate',
            });
            session = this.sessions.get(gameId);
        }
        return session !== undefined && this.settle(session).kind === 'read';
    }

    /** Whether a map build for the game may start (SETTINGS-113). */
    mapBuildPaused(gameId: string): boolean {
        if (!PAUSE_SCOPE.mapBuilds) return false;
        const found = this.find(gameId);
        if (!found) return false;
        return this.paused().some(p => p.gameId === gameId);
    }

    /** The game stopped: what it was asked is forgotten, and "Not now" with it (SETTINGS-108). */
    gameStopped(gameId: string): void {
        if (this.sessions.delete(gameId)) this.broadcast();
    }

    /** Plugins, blocks or answers changed: asks again what every program may do. */
    refresh(): void {
        for (const session of this.sessions.values()) this.settle(session);
        this.broadcast();
    }

    /* ---- screens ---- */

    open(screen: ConsentScreen): void {
        this.screens.set(screen, false);
        this.tell(screen);
    }

    close(screen: ConsentScreen): void {
        this.screens.delete(screen);
    }

    screenCount(): number {
        return this.screens.size;
    }

    /** The first answer wins: a prompt already answered (or gone) is refused with the reason. */
    answer(promptId: string, answer: PromptAnswer): string | null {
        const update = [...this.paused()].find(p => `update:${p.pauseId}` === promptId);
        if (update) return this.answerUpdate(update, answer);
        const session = [...this.sessions.values()].find(s => s.promptId === promptId);
        if (!session) return 'that question was already answered';
        return this.answerFirst(session, answer);
    }

    /* ---- decisions ---- */

    private find(gameId: string) {
        const owner = (this.deps.plugins() ?? []).find(p =>
            p.manifest.games.some(g => g.id === gameId),
        )?.manifest;
        const game = owner?.games.find(g => g.id === gameId);
        return owner && game ? { owner, game } : null;
    }

    private entriesFor(owner: PluginManifest, gameId: string): readonly ConsentEntry[] {
        return this.deps.consents
            .now()
            .entries.filter(e => e.pluginId === owner.id && e.gameId === gameId);
    }

    private decisionOf(session: Session): Decision {
        const { gameId, buildId } = session.attach;
        const found = this.find(gameId);
        if (!found) return { kind: 'refused', reason: 'no-plugin' };
        const blocks = this.deps.blocks.now();
        const pause = this.pauses.get(this.key(found.owner.id, gameId));
        return decide({
            blocked: blocks.kind === 'problem' || blocks.games.has(gameId),
            buildId,
            listed: (found.game.builds ?? []).map(b => b.id),
            entries: this.entriesFor(found.owner, gameId),
            answeredNoBuild: session.answeredNoBuild,
            notNowFirst: session.notNowFirst,
            notNowUpdate: pause?.notNow ?? false,
        });
    }

    /* Decides, then does what a change of decision needs: a prompt, a journal line, a notice. */
    private settle(session: Session): Decision {
        this.syncPauses();
        const decision = this.decisionOf(session);
        const { gameId } = session.attach;
        const wasReadable = session.last === 'read';
        if (decision.kind === 'ask') {
            session.promptId ??= `p${this.nextId++}`;
            if (!session.journaled && this.screens.size === 0) {
                session.journaled = true;
                this.journalNoScreen(gameId);
            }
        } else {
            session.promptId = null;
        }
        if (
            decision.kind === 'refused' &&
            decision.reason === 'never' &&
            session.last !== 'refused'
        )
            this.deps.say(this.neverNotice(gameId));
        if (decision.kind === 'read' && !wasReadable) this.deps.readable(session.attach);
        if (decision.kind !== 'read' && wasReadable) this.deps.unreadable(gameId);
        const changed = session.last !== decision.kind;
        session.last = decision.kind;
        if (changed) this.broadcast();
        return decision;
    }

    /* the PC's journal: both names are manifest text, written as text (SETTINGS-30, 109) */
    private journalNoScreen(gameId: string): void {
        const found = this.find(gameId);
        const game = shownText(found?.game.title ?? gameId);
        const plugin = shownText(found?.owner.name ?? '');
        this.deps.log(
            `[consent] no screen is open: nothing is read of ${game} for ${plugin} until you answer`,
        );
    }

    private neverNotice(gameId: string): string {
        const found = this.find(gameId);
        return `Not read: you chose Never for ${shownText(found?.game.title ?? gameId)} with ${shownText(found?.owner.name ?? '')}.`;
    }

    private key = (pluginId: string, gameId: string) => `${pluginId}\u0000${gameId}`;

    /** Every game an update gave programs the earlier Allow never covered (SETTINGS-112). */
    private paused(): {
        owner: PluginManifest;
        gameId: string;
        added: string[];
        pauseId: string;
    }[] {
        this.syncPauses();
        const out: { owner: PluginManifest; gameId: string; added: string[]; pauseId: string }[] =
            [];
        for (const { manifest } of this.deps.plugins() ?? []) {
            for (const game of manifest.games) {
                const added = addedPrograms(
                    this.entriesFor(manifest, game.id),
                    (game.builds ?? []).map(b => b.id),
                );
                const pause = this.pauses.get(this.key(manifest.id, game.id));
                if (added.length > 0 && pause)
                    out.push({ owner: manifest, gameId: game.id, added, pauseId: pause.pauseId });
            }
        }
        return out;
    }

    /* A pause keeps its id until it is answered; a new set of added programs is a new pause. */
    private syncPauses(): void {
        const live = new Set<string>();
        for (const { manifest } of this.deps.plugins() ?? []) {
            for (const game of manifest.games) {
                const added = addedPrograms(
                    this.entriesFor(manifest, game.id),
                    (game.builds ?? []).map(b => b.id),
                );
                if (added.length === 0) continue;
                const key = this.key(manifest.id, game.id);
                live.add(key);
                const said = added.join(',');
                const kept = this.pauses.get(key);
                if (!kept || kept.added !== said)
                    this.pauses.set(key, {
                        pauseId: `u${this.nextId++}`,
                        added: said,
                        notNow: false,
                    });
            }
        }
        for (const key of [...this.pauses.keys()]) if (!live.has(key)) this.pauses.delete(key);
    }

    /* ---- answers ---- */

    private answerFirst(session: Session, answer: PromptAnswer): string | null {
        const { gameId, buildId } = session.attach;
        const found = this.find(gameId);
        if (!found) return 'no loaded plugin provides that game';
        if (answer === 'not-now') {
            session.notNowFirst = true;
        } else if (
            buildId === null ||
            !BUILD_ID.test(buildId) ||
            !(found.game.builds ?? []).some(b => b.id === buildId)
        ) {
            /* an answer can't widen the manifest, and nothing can key one for a program that
             * matched no listed build: it reads nothing and keeps nothing (SETTINGS-47, 111) */
            session.answeredNoBuild = true;
        } else {
            const problem = this.deps.consents.record(
                this.entry(found, [buildId], answer === 'allow' ? 'allow' : 'never'),
                false,
            );
            if (problem) return problem;
        }
        this.settle(session);
        this.afterAnswer();
        return null;
    }

    private answerUpdate(pause: { owner: PluginManifest; gameId: string }, answer: PromptAnswer) {
        const found = this.find(pause.gameId);
        if (!found) return 'no loaded plugin provides that game';
        const key = this.key(pause.owner.id, pause.gameId);
        if (answer === 'not-now') {
            const kept = this.pauses.get(key);
            if (kept) kept.notNow = true;
        } else {
            const listed = (found.game.builds ?? []).map(b => b.id);
            const problem = this.deps.consents.record(
                this.entry(found, listed, answer === 'allow' ? 'allow' : 'never'),
                true,
            );
            if (problem) return problem;
        }
        this.afterAnswer();
        return null;
    }

    private entry(
        found: { owner: PluginManifest; game: PluginManifest['games'][number] },
        builds: string[],
        answer: ConsentAnswer,
    ): ConsentEntry {
        return {
            pluginId: found.owner.id,
            gameId: found.game.id,
            builds,
            listed: (found.game.builds ?? []).map(b => b.id),
            answer,
        };
    }

    private afterAnswer(): void {
        for (const session of this.sessions.values()) this.settle(session);
        this.broadcast();
    }

    /* ---- what screens are told ---- */

    private broadcast(): void {
        for (const screen of this.screens.keys()) this.tell(screen);
    }

    private tell(screen: ConsentScreen): void {
        const state = this.stateFor(screen);
        const says =
            state.problem !== null ||
            state.prompts.length + state.paused.length + state.blockedAllowed.length > 0;
        if (!says && this.screens.get(screen) !== true) return;
        this.screens.set(screen, says);
        screen.send(JSON.stringify(state));
    }

    stateFor(screen: Pick<ConsentScreen, 'canChange'>): ConsentState {
        const consents = this.deps.consents.now();
        const prompts: ConsentPrompt[] = [];
        const blockedAllowed: ConsentState['blockedAllowed'] = [];
        for (const session of this.sessions.values()) {
            const found = this.find(session.attach.gameId);
            if (!found) continue;
            const slots = slotsOf(found);
            const decision = this.decisionOf(session);
            if (decision.kind === 'refused' && decision.reason === 'blocked-though-allowed')
                blockedAllowed.push({
                    game: slots.game,
                    plugin: { id: slots.plugin.id, name: slots.plugin.name },
                });
            if (decision.kind === 'ask' && session.promptId)
                prompts.push(firstPrompt(session, found, session.promptId, screen));
        }
        const paused = this.paused().map(p => {
            const found = this.find(p.gameId);
            const pause = this.pauses.get(this.key(p.owner.id, p.gameId));
            return { found, p, notNow: pause?.notNow ?? false };
        });
        const pausedOut: ConsentState['paused'] = [];
        for (const { found, p, notNow } of paused) {
            if (!found) continue;
            const slots = slotsOf(found);
            pausedOut.push({
                pauseId: p.pauseId,
                notNow,
                game: slots.game,
                plugin: { id: slots.plugin.id, name: slots.plugin.name },
            });
            prompts.push(updatePrompt(found, p, screen));
        }
        return {
            type: CONSENT_MESSAGE_TYPE,
            problem: consents.kind === 'problem' ? consents.reason : null,
            prompts,
            paused: pausedOut,
            blockedAllowed,
        };
    }
}
