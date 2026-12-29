export interface Picture {
    src: string;
    alt: string;
}
export type ViewId = 'map' | 'items' | 'missions' | 'manual';
export type GamePictures = {
    credit: string;
    game?: Picture;
} & Partial<Record<ViewId, { tablet?: Picture; phone?: Picture }>>;
export const VIEWS: readonly (readonly [id: ViewId, name: string])[];
export function picturesFolder(env?: Record<string, string | undefined>): string | null;
export function readPictures(folder?: string | null): Record<string, GamePictures>;
