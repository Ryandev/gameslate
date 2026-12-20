import { useSyncExternalStore } from 'react';
import { ENGINE_JS_PATH, ENGINE_WASM_PATH } from './engineGuard.js';
import { bytesText, downloads, fractionOf, type FileSizes } from './downloads.js';

const NAMES: Readonly<Record<string, string>> = {
    [ENGINE_WASM_PATH]: 'The game engine',
    [ENGINE_JS_PATH]: "The engine's script",
};

/** What a download is called on the page: the engine's two files by what they are, a game file
 * by its own name. */
export const downloadName = (path: string): string =>
    NAMES[path] ?? path.slice(path.lastIndexOf('/') + 1);

/** One download's line: its name, bytes read of its size, and a bar of the same fraction. */
export function DownloadRow(props: { path: string; sizes: FileSizes }) {
    const all = useSyncExternalStore(downloads.subscribe, downloads.get);
    const d = all[props.path];
    const total = d?.total ?? props.sizes[props.path];
    const loaded = d?.loaded ?? 0;
    const name = downloadName(props.path);
    return (
        <li
            className="demo-download"
            data-path={props.path}
            data-loaded={loaded}
            data-done={d?.done === true}
            data-failed={d?.failed === true}
        >
            <span className="demo-download-line">
                <span>{name}</span>
                <span className="demo-download-bytes">
                    {d?.failed
                        ? 'failed'
                        : d?.done
                          ? 'downloaded'
                          : total === undefined
                            ? 'waiting'
                            : bytesText(loaded, total)}
                </span>
            </span>
            {total !== undefined && (
                <span
                    className="demo-download-bar"
                    role="progressbar"
                    aria-label={`${name} downloaded`}
                    aria-valuemin={0}
                    aria-valuemax={total}
                    aria-valuenow={loaded}
                    aria-valuetext={bytesText(loaded, total)}
                >
                    <span
                        style={{ width: `${Math.round(fractionOf({ loaded, total }) * 100)}%` }}
                    />
                </span>
            )}
        </li>
    );
}

/**
 * The game's stage while the engine is not running yet (DEMO-34): what it waits for, each file
 * with its bytes, and a problem the page found giving the engine its files.
 */
export function StageProgress(props: {
    title: string;
    paths: readonly string[];
    sizes: FileSizes;
    problem?: string | null;
}) {
    return (
        <div className="demo-stage-progress" data-testid="stage-progress">
            <p className="demo-stage-title" role="status">
                {props.title}
            </p>
            <ul className="demo-downloads">
                {props.paths.map(path => (
                    <DownloadRow key={path} path={path} sizes={props.sizes} />
                ))}
            </ul>
            {props.problem && (
                <p className="demo-stage-problem" role="alert">
                    The game could not start: {props.problem}
                </p>
            )}
        </div>
    );
}
