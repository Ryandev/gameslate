import { useEffect, type RefObject } from 'react';
import { watchBars } from './mapRoom.js';
import type { MapCamera } from './useMapCamera.js';

const RESIZE_SETTLE_MS = 120;

interface ResizedStage {
    stageElRef: RefObject<HTMLDivElement | null>;
    vbW: number;
    vbH: number;
}

/** The camera measures its stage again when the page or a bar on it changes size. */
export function useStageResize(camera: MapCamera, { stageElRef, vbW, vbH }: ResizedStage): void {
    /* Re-measure on resize/rotation (again once the layout settles) and when the stage resizes. */
    useEffect(() => {
        const measure = camera.resize;
        measure();
        const stage = stageElRef.current;
        let settled: number | undefined;
        const onWinResize = () => {
            measure();
            window.clearTimeout(settled);
            settled = window.setTimeout(measure, RESIZE_SETTLE_MS);
        };
        window.addEventListener('resize', onWinResize);
        window.addEventListener('orientationchange', onWinResize);
        const unwatch = stage ? watchBars(stage, measure) : null;
        return () => {
            window.clearTimeout(settled);
            window.removeEventListener('resize', onWinResize);
            window.removeEventListener('orientationchange', onWinResize);
            unwatch?.();
        };
    }, [camera, stageElRef, vbW, vbH]);
}
