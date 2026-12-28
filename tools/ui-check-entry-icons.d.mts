export interface CheckActorNotes {
    file: string;
    reference?: { id: string; title: string; namesSafe?: boolean };
}
export function widthsMatch(a: number, b: number): boolean;
export function withCheckActors(actorNotes: CheckActorNotes | undefined): CheckActorNotes;
export const ROW_ICON: string;
