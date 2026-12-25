import { useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { CustomMapPin } from '@gameslate/sdk';
import { dropNote } from '../session/liveMessages.js';

type CustomPins = Record<string, CustomMapPin[]>;

/** What the socket's sink reads to tell a refusal that drops a note from one that doesn't. */
export interface NoteRefusalRefs {
    /** the notes as last rendered */
    notesRef: MutableRefObject<CustomPins>;
    noteNotKeptRef: MutableRefObject<() => void>;
}

/** The latest notes and notice, behind stable refs: the socket opens once and reads them later. */
export function useNoteRefusal(notes: CustomPins, onNoteNotKept: () => void): NoteRefusalRefs {
    const notesRef = useRef(notes);
    notesRef.current = notes;
    const noteNotKeptRef = useRef(onNoteNotKept);
    noteNotKeptRef.current = onNoteNotKept;
    return useMemo(() => ({ notesRef, noteNotKeptRef }), []);
}

/** A refused note goes, and the player is told, only if it is the held save (NETWORK-32). */
export function dropRefusedNote(
    refs: NoteRefusalRefs,
    update: (fn: (prev: CustomPins) => CustomPins) => void,
    refusal: { gameId: string; pinId: string; savedAt: number },
): void {
    const { gameId, pinId, savedAt } = refusal;
    const held = refs.notesRef.current;
    if (dropNote(held, gameId, pinId, savedAt) === held) return;
    update(prev => dropNote(prev, gameId, pinId, savedAt));
    refs.noteNotKeptRef.current();
}
