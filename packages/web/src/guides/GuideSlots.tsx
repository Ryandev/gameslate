import { AddGuideDialog } from './AddGuideDialog.js';
import { GuidePage } from './GuidePage.js';
import type { GuideTabs } from './useGuideTabs.js';

/* The shell's two guide parts, kept here so App stays the wiring: the page in front, and the add box. */

/** The guide in front, or nothing when none is. */
export function GuideInFront({ guides }: { guides: GuideTabs }) {
    const { open } = guides;
    return open ? (
        <GuidePage
            key={open.id}
            guide={open}
            needsReload={guides.needsReload(open)}
            problem={guides.removeError ?? guides.listError}
            onRemove={() => guides.remove(open.id)}
        />
    ) : null;
}

/** The box a "+" opens; a guide it saves comes to the front. */
export function GuideAddSlot(props: { guides: GuideTabs; gameTitle: string }) {
    const { guides } = props;
    if (!guides.adding) return null;
    return (
        <AddGuideDialog
            gameTitle={props.gameTitle}
            error={guides.addError}
            onAdd={async (url, name) => {
                const saved = await guides.add(url, name);
                if (saved) guides.openGuide(saved.id);
                return saved !== null;
            }}
            onClose={() => guides.setAdding(false)}
        />
    );
}
