import { useContext, useEffect, useState } from 'react';
import type { FileGrant, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { FileLines, FilesAsk, MayChange } from './PluginFiles.js';

/*
 * A game's build buttons in Settings → Plugins: one start at a time across the section, its
 * refusal shown at its row, and the plugin's files asked about first while any isn't accepted
 * (docs/specs/plugin-files.md, FILES-09).
 */

type Game = PluginView['games'][number];

/* unknown is neither built nor not: its button claims neither */
const BUILD_LABEL = {
    built: 'Rebuild maps',
    none: 'Build maps',
    unknown: 'Build maps now',
} as const;

/** One folder's row of one game: folders can be shared between games. */
export type Row = { gameId: string; folder: string };
export const isRow = (r: Row | null, gameId: string, folder: string) =>
    r !== null && r.gameId === gameId && r.folder === folder;

/** Build taps across the whole section: one start at a time, its refusal shown at its row. */
export interface BuildStarts {
    /** the row whose start request is waiting for the daemon: feedback at once */
    starting: Row | null;
    failed: (Row & { error: string }) | null;
    build: (gameId: string, folder: string) => void;
}

export function useBuildStarts(api: PluginsApi): BuildStarts {
    const [starting, setStarting] = useState<Row | null>(null);
    const [failed, setFailed] = useState<BuildStarts['failed']>(null);
    const job = api.data?.job;
    const jobKey = job ? `${job.id}:${job.state}` : null;
    /* a refusal is stale once the job it ran into changes */
    useEffect(() => setFailed(null), [jobKey]);
    const build = (gameId: string, folder: string) => {
        setStarting({ gameId, folder });
        setFailed(null);
        api.startJob(gameId, folder).then(
            () => setStarting(null),
            (e: unknown) => {
                setStarting(null);
                setFailed({ gameId, folder, error: e instanceof Error ? e.message : String(e) });
            },
        );
    };
    return { starting, failed, build };
}

function BuildButton(props: {
    game: Game;
    /** this row's build is starting or running */
    working: boolean;
    /** a build is starting or running elsewhere */
    blocked: boolean;
    /** the plugin's files aren't all accepted: the tap shows them first (FILES-09) */
    review: boolean;
    onBuild: () => void;
}) {
    if (props.working) {
        return (
            <button type="button" className="spot-action-btn primary" disabled aria-busy="true">
                <span className="btn-spinner" aria-hidden="true" />
                Building…
            </button>
        );
    }
    return (
        <button
            type="button"
            className="spot-action-btn primary"
            disabled={props.blocked}
            onClick={props.onBuild}
        >
            {props.review ? 'Review files' : BUILD_LABEL[props.game.maps.state]}
        </button>
    );
}

/** One folder to build a game's maps from: its button, its refusal, and the files asked about
 * before a build while any isn't accepted (FILES-09). */
export function SourceRow(props: {
    folder: string;
    /** how a folder the player agreed to is named: `folder` then carries no path (GAMEDIR-07) */
    shown?: string | undefined;
    game: Game;
    /** a folder is named only when there are several to tell apart */
    several: boolean;
    /** the player blocked map builds from this folder (SETTINGS-76) */
    blocked: boolean;
    onBlock: (blocked: boolean) => void;
    working: boolean;
    builds: BuildStarts;
    running: boolean;
    files: PluginView['files'];
    accept: (grants: readonly FileGrant[]) => Promise<void>;
}) {
    const { folder, game, builds, files } = props;
    const [reviewing, setReviewing] = useState(false);
    const mayChange = useContext(MayChange);
    return (
        <div className="plugin-source-row">
            <div className="plugin-source">
                {props.several && (
                    <span className="plugin-source-folder">{props.shown ?? folder}</span>
                )}
                {props.blocked && <span className="plugin-job-note is-error">Blocked</span>}
                {mayChange && !props.blocked && (
                    <BuildButton
                        game={game}
                        working={props.working}
                        blocked={builds.starting !== null || props.running}
                        review={!files.accepted}
                        onBuild={() =>
                            files.accepted ? builds.build(game.id, folder) : setReviewing(true)
                        }
                    />
                )}
                {mayChange && (
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => props.onBlock(!props.blocked)}
                    >
                        {props.blocked ? 'Allow folder' : 'Block folder'}
                    </button>
                )}
            </div>
            {builds.failed && isRow(builds.failed, game.id, folder) && (
                <p className="plugin-job-note is-error" role="alert">
                    {builds.failed.error}
                </p>
            )}
            {reviewing && !files.accepted && (
                <FilesAsk
                    lines={files.lines}
                    grants={files.grants}
                    problem={files.problem}
                    allowLabel="Allow and build"
                    onAllow={async grants => {
                        await props.accept(grants);
                        setReviewing(false);
                        builds.build(game.id, folder);
                    }}
                    onCancel={() => setReviewing(false)}
                />
            )}
        </div>
    );
}

/** The folder the PC found a game running from, shown before anything is read from it: the
 * player's yes makes it a place to build from, their no leaves it be (GAMEDIR-07, 08). */
export function FoundFolder(props: {
    game: Game;
    found: { id: string; folder: string };
    files: PluginView['files'];
    answer: (id: string, use: boolean) => Promise<void>;
}) {
    const { game, found, files } = props;
    const [problem, setProblem] = useState<string | null>(null);
    /* the answer's failure is caught below and shown: nothing is left to await at a click */
    const send = (use: boolean) =>
        props.answer(found.id, use).then(
            () => setProblem(null),
            (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)),
        );
    return (
        <div className="plugin-source-row">
            <p className="plugin-job-note">
                {game.title} is running from{' '}
                <span className="plugin-source-folder">{found.folder}</span>. Build maps from it?
            </p>
            <p className="plugin-job-note">GameSlate remembers this folder for {game.title}.</p>
            <FileLines lines={files.lines} />
            <div className="plugin-source">
                <button
                    type="button"
                    className="spot-action-btn primary"
                    onClick={() => {
                        /* `send` shows a refusal itself: nothing is left to await at a click */
                        void send(true);
                    }}
                >
                    Use this folder
                </button>
                <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                        /* as above */
                        void send(false);
                    }}
                >
                    Not this one
                </button>
            </div>
            {problem && (
                <p className="plugin-job-note is-error" role="alert">
                    {problem}
                </p>
            )}
        </div>
    );
}
