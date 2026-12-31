import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { guardNotNull, type CellView, type CloseUp } from '@mabelguide/sdk';
import {
    CloseUpLoader,
    type CloseUpEnv,
    type CloseUpFrame,
    type CloseUpPicture,
} from './closeUpLoader.js';
import type { MapMode } from './map-mode.js';

/*
 * MAP-614 to MAP-619: the hook that feeds the Map's frames to the close-up loader and answers the
 * pictures to draw, and the layer that draws them. The camera moves without React, so the hook
 * listens to it, one look a frame at most.
 */

/** A zoom is under way until the camera has held one zoom this long (as the stand-in's quiet time). */
const ZOOM_QUIET_MS = 150;
const FADE_MS = 150;

/** What the Map gives the hook: the camera's side, and the floor's. */
export interface CloseUpFeed {
    camera: {
        onFrame: (listener: () => void) => () => void;
        screenView: () => {
            zoom: number;
            cssPixelsPerUnit: number;
            view: { x: number; y: number; width: number; height: number };
        };
    };
    floorKey: string;
    /** left out when the layer has none: then nothing is held or drawn */
    closeUp: CloseUp | undefined;
    cellView: CellView;
    mode: MapMode;
    tilted: boolean;
    /** the ids the build lists as built (`assets-manifest.json`'s `maps`) */
    built: ReadonlySet<string>;
    urlOf: (imageId: string, tries: number) => string;
}

const prefersReducedMotion = (): boolean =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function browserEnv(urlOf: CloseUpEnv['urlOf']): CloseUpEnv {
    return {
        makeImage: () => {
            const image = new Image();
            image.className = 'map-closeup-img';
            image.alt = '';
            image.draggable = false;
            return image;
        },
        urlOf,
        nowMs: () => window.performance.now(),
        later: (run, ms) => window.setTimeout(run, ms),
        cancel: handle => window.clearTimeout(Number(handle)),
        fadeMs: prefersReducedMotion() ? 0 : FADE_MS,
    };
}

/** The close pictures to draw now; `null` feed: the Map has none to draw here. */
export function useCloseUp(feed: CloseUpFeed | null): CloseUpPicture[] {
    const [pictures, setPictures] = useState<CloseUpPicture[]>([]);
    const latest = useRef(feed);
    latest.current = feed;
    const evaluateRef = useRef<() => void>(() => undefined);
    const loaderRef = useRef<CloseUpLoader | null>(null);
    const camera = feed?.camera;

    /* a new floor: a picture decoding late is not judged against the old floor's frame */
    useLayoutEffect(() => {
        loaderRef.current?.floorChanged();
    }, [feed?.floorKey]);

    /* after the commit that draws the pictures (and brings back the flat drawing of a room whose
     * picture went), the released pictures leave the page: no frame is left with neither */
    useLayoutEffect(() => {
        loaderRef.current?.flush();
    }, [pictures]);

    useEffect(() => {
        let lastZoom: number | null = null;
        let zooming = false;
        let quiet: number | undefined;
        let frame = 0;
        /* MAP-628: the Map as the camera has it this instant; the loader asks for it on its own
         * events too (a decode, a retry), so none plans from a frame older than the camera */
        const currentFrame = (): CloseUpFrame | null => {
            const now = latest.current;
            if (!now?.closeUp) return null;
            const seen = now.camera.screenView();
            if (lastZoom !== null && seen.zoom !== lastZoom) {
                zooming = true;
                window.clearTimeout(quiet);
                quiet = window.setTimeout(() => {
                    zooming = false;
                    evaluateRef.current();
                }, ZOOM_QUIET_MS);
            }
            lastZoom = seen.zoom;
            return {
                floorKey: now.floorKey,
                closeUp: now.closeUp,
                cellView: now.cellView,
                zoom: seen.zoom,
                view: seen.view,
                cssPixelsPerUnit: seen.cssPixelsPerUnit,
                devicePixelRatio: window.devicePixelRatio || 1,
                zooming,
                mode: now.mode,
                tilted: now.tilted,
                built: now.built,
            };
        };
        const loader = new CloseUpLoader(
            browserEnv((id, tries) => {
                const now = latest.current;
                guardNotNull(now, 'a close picture was asked for with no Map to draw it');
                return now.urlOf(id, tries);
            }),
            () => setPictures(loader.pictures()),
            currentFrame,
        );
        loaderRef.current = loader;
        const evaluate = () => loader.update(currentFrame());
        evaluateRef.current = evaluate;
        const off = latest.current?.camera.onFrame(() => {
            if (frame === 0) {
                frame = window.requestAnimationFrame(() => {
                    frame = 0;
                    evaluate();
                });
            }
        });
        evaluate();
        return () => {
            off?.();
            window.cancelAnimationFrame(frame);
            window.clearTimeout(quiet);
            loader.dispose();
            loaderRef.current = null;
            evaluateRef.current = () => undefined;
        };
    }, [camera]);

    useEffect(() => {
        evaluateRef.current();
    }, [feed?.closeUp, feed?.floorKey, feed?.cellView, feed?.mode, feed?.tilted, feed?.built]);
    /* the state lags the spoiler level by an effect: a cell no longer shown has no picture here */
    return pictures.filter(p => feed?.cellView(p.cell) === 'shown');
}

/** The decoded pictures, each over its box of the floor; they fade in as they are put in (CSS). */
export function CloseUpPictures({
    pictures,
    cells,
    vbW,
    vbH,
}: {
    pictures: readonly CloseUpPicture[];
    cells: CloseUp['cells'];
    vbW: number;
    vbH: number;
}) {
    if (pictures.length === 0) return null;
    return (
        <div className="map-closeup" aria-hidden="true">
            {pictures.map(p => {
                const box = cells[p.cell]?.box;
                if (!box) return null;
                return (
                    <div
                        key={`${p.cell}/${p.imageId}`}
                        className="map-closeup-room"
                        data-close-cell={p.cell}
                        style={{
                            left: `${(box[0] / vbW) * 100}%`,
                            top: `${(box[1] / vbH) * 100}%`,
                            width: `${(box[2] / vbW) * 100}%`,
                            height: `${(box[3] / vbH) * 100}%`,
                        }}
                        ref={el => {
                            if (el && p.image.parentElement !== el) el.appendChild(p.image);
                        }}
                    />
                );
            })}
        </div>
    );
}
