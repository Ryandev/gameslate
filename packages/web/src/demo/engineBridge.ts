import type { GamePhase } from '@mabelguide/sdk';
import type { EngineInfo } from './engineInfo.js';

/**
 * What the engine's frame shows the page once it is running: its window (same origin) and the
 * description of the verified build. The pane publishes it; the live line reads from it. Nothing
 * is published for an engine that was refused or never started.
 */
export interface RunningEngine {
    window: Window;
    info: EngineInfo;
}

/** Whether the plugin is reading the engine: shown on the page, so a failure is never silent. */
export type LiveStatus =
    | { state: 'recorded' }
    /** `readings`: how many the plugin has delivered to the app since it started */
    | {
          state: 'running';
          readings: number;
          /** the last reading's phase, place and where the player stood: said on the page (as
           * data attributes) so a check can see whether the app follows the player. An attract
           * demo is phase 'title' at the demo's level, with the demo's marine (idtech1 0.9.0). */
          last?: {
              phase: GamePhase;
              locationId: string;
              x: number | null;
              y: number | null;
              /** which way the player faces: a check can see the mouse does not turn them (DEMO-31) */
              heading: number | null;
          };
      }
    | { state: 'failed'; message: string };

type Listener = () => void;

let current: RunningEngine | null = null;
let status: LiveStatus = { state: 'recorded' };
const listeners = new Set<Listener>();

export const engineBridge = {
    publish: (engine: RunningEngine | null): void => {
        current = engine;
        for (const l of listeners) l();
    },
    current: (): RunningEngine | null => current,
    status: (): LiveStatus => status,
    setStatus: (next: LiveStatus): void => {
        status = next;
        for (const l of listeners) l();
    },
    subscribe: (l: Listener): (() => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
    },
};
