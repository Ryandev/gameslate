import type { PluginManifest } from '@mabelguide/sdk';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { answerRows, answersFor } from './consent-answers.js';
import {
    CONSENT_MESSAGE_TYPE,
    type ConsentAnswers,
    type ConsentPrompt,
    type ConsentState,
} from './consent-messages.js';
import { coveredByUpdate, decide, isOpenedProgram, type Decision } from './consent-decision.js';
import { factsOf, neverLine, noScreenLine, type Facts } from './consent-facts.js';
import {
    entryOf,
    firstPrompt,
    issueId,
    sameRun,
    slotsOf,
    updatePrompt,
    type Attach,
    type Run,
    type RunIdentity,
    type SeenExe,
    type Session,
} from './consent-view.js';
import { UpdatePauses } from './consent-pauses.js';
import { readChanged, type FolderDeps } from './consent-folders.js';
import type { ConsentEntry, ConsentsNow, ReadingConsents } from './reading-consents.js';
import { notReadNotice, type BlocksNow, type ReadingBlocks } from './reading-blocks.js';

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

/** What the daemon's own look at a process's file gave: the path, a refusal by the OS (a sandboxed
 * service, SETTINGS-368) or a process that has gone. */
export type ExeRead = SeenExe | { kind: 'gone' };

export interface ConsentDeskDeps extends FolderDeps {
    consents: Pick<
        ReadingConsents,
        | 'now'
        | 'record'
        | 'forget'
        | 'forgetAllows'
        | 'keepBuildAllows'
        | 'checkWritable'
        | 'forgetGame'
    >;
    blocks: Pick<ReadingBlocks, 'now'>;
    /** the loaded plugins, or null before they are (nothing is read then) */
    plugins: () => readonly { manifest: PluginManifest }[] | null;
    pc: () => PcGameFolders | null;
    /** the program's real path, from the daemon's own look at the process */
    exePathOf: (pid: number) => ExeRead;
    /** the PC's journal: never the problem log */
    log: (line: string) => void;
    /** says why a running game isn't read, where the screens show that (SETTINGS-75) */
    say: (notice: string | null, onlyIf?: string) => void;
    /* `say(null, notice)` takes `notice` back while it is still the one shown (SETTINGS-119) */
    /** a program is read from now on / no longer */
    readable: (attach: Attach) => void;
    unreadable: (gameId: string) => void;
    /** an answer, a block or the plugins changed, and every program asked about was decided again:
     * a reader still searching for a game no question is open about looks at the answers itself */
    changed?: () => void;
}

/* the game and plugin of a state line: ids and names, no version */
const namedOf = (slots: ReturnType<typeof slotsOf>) => ({
    game: slots.game,
    plugin: { id: slots.plugin.id, name: slots.plugin.name },
});

/* whether the run is one found on Windows, where every run is "found running": not RetroArch's
 * network commands, which run off Windows (WINMEM-12) */
function isWindowsRun(run: Run | undefined): boolean {
    if (run === undefined) return false;
    switch (run.via) {
        case undefined:
        case 'emulator-memory':
            return true;
        case 'network-commands':
            return false;
    }
}

const BUILD_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** What a wrapper last said it opened (`bridge:reading`). */
export interface OpenedBy {
    program: string;
    pid: number;
    buildId: string | null;
}

export class ConsentDesk {
    private readonly sessions = new Map<string, Session>();
    private readonly pauses = new UpdatePauses({
        plugins: () => this.deps.plugins(),
        entriesFor: (owner, gameId) => this.entriesFor(owner, gameId),
        nextId: () => this.nextId++,
    });
    /* each screen, and whether what it was last sent said anything: a screen with nothing to be told
     * is sent nothing, so an app that doesn't know these messages is never sent one */
    private readonly screens = new Map<ConsentScreen, boolean>();
    private nextId = 1;
    /* games whose Not now was said to a reader that a launch wrapper then took over from, with the
     * build it was said for: the wrapper's session for that same build starts from it (SETTINGS-825) */
    private readonly handedNotNow = new Map<string, string>();
    /* the files as read for the frame being decided: one read of each, however many games ask (a
     * hand edit still applies at the next frame, since each entry point starts a new one) */
    private frame: { consents: ConsentsNow; blocks: BlocksNow } | null = null;

    constructor(private readonly deps: ConsentDeskDeps) {}

    /* ---- what readers ask ---- */

    /** A reader matched a program for a game: nothing is read until the decision says so. */
    attached(attach: Attach): Decision {
        this.frame = null;
        const old = this.sessions.get(attach.gameId);
        /* the same program said again (a wrapper reconnecting) keeps its question and its Not now */
        if (
            old &&
            old.attach.pid === attach.pid &&
            old.attach.buildId === attach.buildId &&
            sameRun(old.attach.run, attach.run)
        ) {
            old.attach = attach;
            return this.settle(old);
        }
        /* another run of the game: the first run's folder goes with it (GAMEDIR-43) */
        if (old?.attach.run !== undefined) this.deps.programGone?.(attach.gameId);
        /* taken only by a wrapper's session for the same build, and by nothing later */
        const handed = this.handedNotNow.get(attach.gameId);
        this.handedNotNow.delete(attach.gameId);
        const session: Session = {
            attach,
            exe: null,
            facts: null,
            promptId: null,
            notNowFirst: attach.started === 'through-mabel' && handed === attach.buildId,
            answeredNoBuild: false,
            journaled: false,
            last: null,
        };
        session.facts = this.factsOf(session);
        this.sessions.set(attach.gameId, session);
        /* another program under the same game: what was read of the old one is no longer */
        if (old?.last === 'read') this.deps.unreadable(attach.gameId);
        return this.settle(session);
    }

    /* what the daemon saw of the program: taken again when the plugins load after it (SETTINGS-111) */
    private factsOf(session: Pick<Session, 'attach' | 'exe'>): Facts | null {
        const { attach } = session;
        /* asked at each attach and at each refresh, so a plugin loaded mid-game is asked too (GAMEDIR-17) */
        /* a PC game's folder is not looked up through its process: it is offered at the Allow, from the
         * checked path (GAMEDIR-40) */
        if (attach.pid !== null && attach.run === undefined)
            this.deps.programSeen?.(attach.gameId, attach.pid);
        const found = this.find(attach.gameId);
        const pc = this.deps.pc();
        if (!found || !pc) return null;
        const looked = this.exeOf(attach);
        /* a program gone since the question was asked keeps what it showed (SETTINGS-540) */
        if (looked.kind !== 'gone') session.exe = looked;
        const exe: ExeRead = looked.kind === 'gone' ? (session.exe ?? looked) : looked;
        return factsOf({
            owner: found.owner,
            game: found.game,
            buildId: attach.buildId,
            exePath: exe.kind === 'path' ? exe.path : null,
            ...(exe.kind === 'refused' ? { pathRefused: true as const } : {}),
            started: attach.started,
            ...(isWindowsRun(attach.run) ? { windowsRun: true as const } : {}),
            others: (this.deps.plugins() ?? []).map(p => p.manifest),
            pc,
        });
    }

    /* the program's file. No process id is a program not seen, never one that has gone: its file is
     * not taken as safe (SETTINGS-541) */
    private exeOf({ run, pid }: Attach): ExeRead {
        if (run === undefined) return pid === null ? { kind: 'refused' } : this.deps.exePathOf(pid);
        return run.path === null ? { kind: 'refused' } : { kind: 'path', path: run.path };
    }

    /** A launch wrapper opened a game (`bridge:reading`): the program is asked about. */
    fromWrapper(msg: { gameId: string; program: string; pid: number; buildId: string | null }) {
        return this.attached({ ...msg, started: 'through-mabel' });
    }

    /** A PC game was found running on Windows and identified (WINGAME-05): asked about as a
     * program the daemon found, not one it started. */
    fromProgram(msg: { gameId: string; program: string; pid: number; buildId: string; run: Run }) {
        return this.attached({ ...msg, started: 'found-running' });
    }

    /** An emulator was found running, and the game's disc is known (SETTINGS-120): asked about
     * with the emulator as the program and the disc's image as the build. A PC game already asked
     * about under the same game id keeps the game's one question. */
    fromEmulator(msg: {
        gameId: string;
        program: string;
        pid: number | null;
        buildId: string;
        run: Run;
    }): void {
        const held = this.sessions.get(msg.gameId)?.attach.run;
        if (held !== undefined && held.via === undefined) return;
        /* the reader asks `standing` and `mayReadRun`: the decision here is for the screens */
        void this.attached({ ...msg, started: 'found-running' });
    }

    /** What the answers kept say of a game's build with no program asked about: whether an
     * emulator may be opened to look for it at all (SETTINGS-120). Nothing is made by asking. */
    standing(gameId: string, buildId: string): Decision {
        this.frame = null;
        return this.decisionOf({
            attach: { gameId, buildId, program: null, pid: null, started: 'found-running' },
            answeredNoBuild: false,
            notNowFirst: false,
        });
    }

    /** "Not read: ..." for a blocked game, or for the file that can't be used (SETTINGS-75, 78). */
    notReadLine(gameId: string, problem: string | null): string {
        return notReadNotice(this.find(gameId)?.game.title ?? gameId, problem);
    }

    /** Whether one run of a PC game may be read now (WINGAME-10): only the run the player was
     * shown (process id, start time, build, path), never a game id. Nothing is made by asking. */
    mayReadRun(run: RunIdentity): boolean {
        this.frame = null;
        const session = this.sessions.get(run.gameId);
        const { attach } = session ?? {};
        if (!session || !attach || attach.run === undefined) return false;
        const same =
            attach.pid === run.pid && attach.buildId === run.buildId && sameRun(attach.run, run);
        return same && this.settle(session).kind === 'read';
    }

    /** The run's program has left (WINGAME-12): its question is withdrawn with it, so an Allow
     * can't be stored for a program that is gone. Only that exact run (process id and start time):
     * a second run of the game keeps its own question. */
    runEnded(run: RunIdentity): void {
        const session = this.dropRun(run);
        if (session?.last === 'read') readChanged(this.deps, session.attach, false);
        if (session) this.broadcast();
    }

    /** A launch wrapper takes the game over from the daemon's own reader (NETCMD-15): that
     * reader's question goes, and no screen is told a game stopped. */
    handedOver(run: RunIdentity): void {
        const session = this.dropRun(run);
        if (!session) return;
        /* the player's Not now was for the game, not for the reader that asked: the wrapper's
         * session starts from it (SETTINGS-825), until the game stops */
        if (session.notNowFirst) this.handedNotNow.set(run.gameId, run.buildId);
        this.broadcast();
    }

    /* forgets exactly this run's question, with the "you chose Never" line it put up */
    private dropRun(run: RunIdentity): Session | null {
        this.frame = null;
        const session = this.sessions.get(run.gameId);
        if (!session || session.attach.pid !== run.pid || !sameRun(session.attach.run, run))
            return null;
        this.sessions.delete(run.gameId);
        if (session.last === 'refused') this.deps.say(null, this.neverNotice(run.gameId));
        return session;
    }

    /** Whether the game's state may be taken now (SETTINGS-107, 113, 117). `opened` is what the
     * sending wrapper last opened, or null when it never said (SETTINGS-666): a state is read only
     * while the question is about that program, and a wrapper that said nothing is not read while
     * the session names a process. With no session, a state is asked about as the program the
     * wrapper opened, or as one no one named. A PC game's session is never a yes here (WINGAME-10). */
    mayRead(gameId: string, opened: OpenedBy | null): boolean {
        this.frame = null;
        let session = this.sessions.get(gameId);
        if (session?.attach.run !== undefined) return false;
        if (
            session &&
            !(opened ? isOpenedProgram(session.attach, opened) : session.attach.pid === null)
        )
            return false;
        if (!session) {
            /* the session of a copy that closed went with the game's: made again from what this
             * wrapper opened, not from a program no one named */
            this.attached({
                gameId,
                program: opened?.program ?? null,
                pid: opened?.pid ?? null,
                buildId: opened?.buildId ?? null,
                started: 'through-mabel',
            });
            session = this.sessions.get(gameId);
        }
        return session !== undefined && this.settle(session).kind === 'read';
    }

    /** Whether a map build for the game may start (SETTINGS-113). */
    mapBuildPaused(gameId: string): boolean {
        this.frame = null;
        if (!PAUSE_SCOPE.mapBuilds) return false;
        return !!this.find(gameId) && this.pauses.list().some(p => p.gameId === gameId);
    }

    /** The last launch wrapper left: one that never opened the game takes no Not now with it
     * (SETTINGS-825); a game it did open has its own session, which is not touched. */
    wrappersGone(): void {
        this.handedNotNow.clear();
    }

    /** The game stopped: what it was asked is forgotten, and "Not now" with it (SETTINGS-108). */
    gameStopped(gameId: string): void {
        this.frame = null;
        const session = this.sessions.get(gameId);
        /* its "you chose Never" line goes with the game, while it is still the one shown */
        if (session?.last === 'refused') this.deps.say(null, this.neverNotice(gameId));
        this.deps.programGone?.(gameId);
        this.handedNotNow.delete(gameId);
        if (this.sessions.delete(gameId)) this.broadcast();
    }

    /** The player forgets what they answered for a plugin and a game (SETTINGS-119): it asks again
     * at the next attach, and a game being read stops until then. Returns why not, or null. */
    forget(pluginId: string, gameId: string): string | null {
        this.frame = null;
        const had = answersFor(this.files().consents, pluginId, gameId);
        if (had.length === 0) return 'that answer is not kept';
        const notice = this.neverNotice(gameId);
        const why = this.deps.consents.forget(pluginId, gameId);
        if (why === null && had.some(e => e.answer === 'never')) this.deps.say(null, notice);
        this.refresh();
        return why;
    }

    /** Forgets a removed or re-added plugin's Allows (SETTINGS-125, 126); throws why not (128). */
    forgetPlugin(pluginId: string): void {
        if (this.deps.consents.forgetAllows(pluginId) === 'forgot') this.refresh();
    }

    /** Throws while the answers file can't be read or written (SETTINGS-906). */
    checkAllowsWritable(): void {
        this.deps.consents.checkWritable();
    }

    /** Keeps a plugin's Allows only for the builds another version lists as the same kind (SETTINGS-906);
     * throws why not. */
    keepBuildAllows(
        pluginId: string,
        kept: ReadonlyArray<{ gameId: string; buildId: string }>,
    ): void {
        if (this.deps.consents.keepBuildAllows(pluginId, kept) === 'forgot') this.refresh();
    }

    /**
     * Forgets what was answered for a game, whichever plugin it was given to: all of it, or only
     * the Nevers (SETTINGS-259, 272). A "Not now" this session goes with it, so the game asks again.
     * Throws while the answers file can't be read or written, changing nothing (SETTINGS-275). It
     * changes the file and nothing the screens or a session show: the caller says `forgotten` and
     * refreshes once its whole change has held, so a change that didn't hold changes nothing
     * (SETTINGS-261, 284).
     */
    forgetGame(gameId: string, which: 'all' | 'nevers'): 'forgot' | 'had-none' {
        this.frame = null;
        return this.deps.consents.forgetGame(gameId, which);
    }

    /** The forgetting of `forgetGame` held: the "you chose Never" line goes, and the game's Not now
     * with it, so it asks again (SETTINGS-272). */
    forgotten(gameId: string, which: 'all' | 'nevers'): void {
        this.frame = null;
        this.deps.say(null, this.neverNotice(gameId));
        const session = this.sessions.get(gameId);
        if (which === 'all') this.handedNotNow.delete(gameId);
        if (session && which === 'all') {
            session.notNowFirst = false;
            session.answeredNoBuild = false;
        }
    }

    /** Plugins, blocks or answers changed: asks again what every program may do. */
    refresh(): void {
        this.frame = null;
        for (const session of this.sessions.values()) {
            session.facts = this.factsOf(session);
            this.settle(session);
        }
        this.broadcast();
        this.deps.changed?.();
    }

    /* ---- screens ---- */

    open(screen: ConsentScreen): void {
        this.frame = null;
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
        this.frame = null;
        const update = [...this.pauses.list()].find(p => `update:${p.pauseId}` === promptId);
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

    private files() {
        this.frame ??= { consents: this.deps.consents.now(), blocks: this.deps.blocks.now() };
        return this.frame;
    }

    private entriesFor(owner: PluginManifest, gameId: string): readonly ConsentEntry[] {
        return this.files().consents.entries.filter(
            e => e.pluginId === owner.id && e.gameId === gameId,
        );
    }

    private decisionOf(
        session: Pick<Session, 'attach' | 'answeredNoBuild' | 'notNowFirst'>,
    ): Decision {
        const { gameId, buildId } = session.attach;
        const found = this.find(gameId);
        if (!found) return { kind: 'refused', reason: 'no-plugin' };
        if (session.attach.run !== undefined && session.attach.run.path === '')
            return { kind: 'refused', reason: 'no-file' };
        const { blocks, consents } = this.files();
        const pause = this.pauses.get(found.owner.id, gameId);
        return decide({
            /* a file that can't be used reads nothing: an answer held only in memory included
             * (SETTINGS-290) */
            blocked:
                blocks.kind === 'problem' ||
                consents.kind === 'problem' ||
                blocks.games.has(gameId),
            buildId,
            builds: found.game.builds ?? [],
            entries: this.entriesFor(found.owner, gameId),
            answeredNoBuild: session.answeredNoBuild,
            notNowFirst: session.notNowFirst,
            notNowUpdate: pause?.notNow ?? false,
        });
    }

    /* Decides, then does what a change of decision needs: a prompt, a journal line, a notice. */
    private settle(session: Session): Decision {
        this.pauses.sync();
        const decision = this.decisionOf(session);
        const { gameId } = session.attach;
        let idMoved = false;
        const wasReadable = session.last === 'read';
        if (decision.kind === 'ask') {
            idMoved = issueId(session, this.find(gameId));
            if (!session.journaled && this.screens.size === 0) {
                session.journaled = true;
                this.deps.log(noScreenLine(this.find(gameId), gameId));
            }
        } else {
            session.promptId = null;
            session.asked = null;
        }
        if (
            decision.kind === 'refused' &&
            decision.reason === 'never' &&
            session.last !== 'refused'
        )
            this.deps.say(this.neverNotice(gameId));
        if ((decision.kind === 'read') !== wasReadable)
            readChanged(this.deps, session.attach, !wasReadable);
        const changed = session.last !== decision.kind;
        session.last = decision.kind;
        if (changed || idMoved) this.broadcast();
        return decision;
    }

    private neverNotice = (gameId: string): string => neverLine(this.find(gameId), gameId);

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
                entryOf(found, [buildId], answer === 'allow' ? 'allow' : 'never'),
                false,
            );
            if (problem) return problem;
        }
        this.afterAnswer();
        return null;
    }

    private answerUpdate(pause: { owner: PluginManifest; gameId: string }, answer: PromptAnswer) {
        const found = this.find(pause.gameId);
        if (!found) return 'no loaded plugin provides that game';
        if (answer === 'not-now') {
            this.pauses.notNow(pause.owner.id, pause.gameId);
        } else {
            const listed = (found.game.builds ?? []).map(b => b.id);
            const covered =
                answer === 'allow'
                    ? coveredByUpdate(
                          found.game.builds ?? [],
                          this.entriesFor(found.owner, found.game.id),
                      )
                    : listed;
            const problem = this.deps.consents.record(
                entryOf(found, covered, answer === 'allow' ? 'allow' : 'never'),
                true,
            );
            if (problem) return problem;
        }
        this.afterAnswer();
        return null;
    }

    private afterAnswer(): void {
        this.frame = null;
        for (const session of this.sessions.values()) this.settle(session);
        this.broadcast();
        this.deps.changed?.();
    }

    /* ---- what screens are told ---- */

    private broadcast(): void {
        for (const screen of this.screens.keys()) this.tell(screen);
    }

    private tell(screen: ConsentScreen): void {
        const state = this.stateOf(screen);
        const says =
            state.problem !== null ||
            state.prompts.length +
                state.paused.length +
                state.blockedAllowed.length +
                state.waiting.length +
                state.reading.length >
                0;
        if (!says && this.screens.get(screen) !== true) return;
        this.screens.set(screen, says);
        screen.send(JSON.stringify(state));
    }

    /** What `screen` is shown now, from the files as they are now. */
    stateFor(screen: Pick<ConsentScreen, 'canChange'>): ConsentState {
        this.frame = null;
        return this.stateOf(screen);
    }

    /** Why the answers file can't be used (nothing is read meanwhile, SETTINGS-290), or null. */
    problem(): string | null {
        this.frame = null;
        const consents = this.files().consents;
        return consents.kind === 'problem' ? consents.reason : null;
    }

    /** What was answered for one plugin and game, with the builds each answer covers: for the daemon's
     * own status (SETTINGS-255); it is never sent to a screen (SETTINGS-283). */
    entriesOf(pluginId: string, gameId: string): readonly ConsentEntry[] {
        this.frame = null;
        return answersFor(this.files().consents, pluginId, gameId);
    }

    /** The answers kept, for Settings (SETTINGS-119). Who may ask is the route's
     * (route-levels.test.ts): a screen that may change settings. */
    answers(): ConsentAnswers {
        this.frame = null;
        return answerRows(
            this.files().consents,
            (this.deps.plugins() ?? []).map(p => p.manifest),
        );
    }

    private stateOf(screen: Pick<ConsentScreen, 'canChange'>): ConsentState {
        const consents = this.files().consents;
        const prompts: ConsentPrompt[] = [];
        const blockedAllowed: ConsentState['blockedAllowed'] = [];
        const waiting: ConsentState['waiting'] = [];
        const reading: ConsentState['reading'] = [];
        for (const session of this.sessions.values()) {
            const found = this.find(session.attach.gameId);
            if (!found) continue;
            const decision = this.decisionOf(session);
            const named = namedOf(slotsOf(found));
            const which = decision.kind === 'refused' ? decision.reason : decision.kind;
            if (which === 'blocked-though-allowed') blockedAllowed.push(named);
            if (which === 'not-now') waiting.push(named);
            if (which === 'read') reading.push(named);
            if (which === 'ask' && session.promptId)
                prompts.push(firstPrompt(session, found, session.promptId, screen));
        }
        const pausedOut: ConsentState['paused'] = [];
        for (const p of this.pauses.list()) {
            const found = this.find(p.gameId);
            if (!found) continue;
            const notNow = this.pauses.get(p.owner.id, p.gameId)?.notNow ?? false;
            pausedOut.push({ pauseId: p.pauseId, notNow, ...namedOf(slotsOf(found)) });
            /* after Not now the question waits in Settings; the banner still says it is paused */
            if (!notNow)
                prompts.push(
                    updatePrompt(found, p, screen, this.entriesFor(found.owner, p.gameId)),
                );
        }
        return {
            type: CONSENT_MESSAGE_TYPE,
            problem: consents.kind === 'problem' ? consents.reason : null,
            prompts,
            waiting,
            reading,
            paused: pausedOut,
            blockedAllowed,
        };
    }
}
