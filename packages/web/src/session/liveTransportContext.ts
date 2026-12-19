import { createContext } from 'react';
import type { LiveTransportFactory } from './liveSocket.js';

/**
 * Where the live state comes from. The app's own build leaves it unset (the daemon's `/ws`); the
 * browser demo provides an in-page source here.
 */
export const LiveTransportContext = createContext<LiveTransportFactory | undefined>(undefined);
