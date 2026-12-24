import type { MonoLayout } from './mono-layouts.js';
import type { MonoMemory } from './mono-memory.js';

/** How many fields the class read as `row` has. The newer Mono keeps a generic instance's only in the
 * class it was made from: past the instance itself is some other object. */
export function readFieldCount(
    memory: MonoMemory,
    { fieldCount, genericInstance }: MonoLayout['cls'],
    row: DataView,
): number {
    if (genericInstance === null || row.getUint8(genericInstance.kindAt) !== genericInstance.kind)
        return row.getInt32(fieldCount, true);
    const madeFrom = memory.pointerIn(row, genericInstance.madeFrom);
    const definition = memory.pointer(madeFrom + genericInstance.definition);
    return memory.read(definition + fieldCount, 4).getInt32(0, true);
}
