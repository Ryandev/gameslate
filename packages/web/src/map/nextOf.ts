import type { MapPanelProps } from './map-types.js';

/* SPOILERS-72: the pin Next names and its step's title, as the card's waypoint button says them */
export const nextOf = (p: Pick<MapPanelProps, 'nextPinId' | 'nextStepTitle' | 'nextPlaceId'>) =>
    p.nextPinId && p.nextStepTitle
        ? { pinId: p.nextPinId, title: p.nextStepTitle, placeId: p.nextPlaceId ?? undefined }
        : null;
