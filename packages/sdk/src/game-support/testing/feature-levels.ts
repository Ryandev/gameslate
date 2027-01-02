/*
 * The features' own starred names (SUPPORT-48): `x.*` is every field straight under `x`, `x=*` every
 * word of a closed list. Each with how many it takes now, so one more fails the test, and whoever added
 * it looks at whether the feature still says what a player gets, or a new one is needed.
 */
export const FEATURE_LEVELS: Readonly<Record<string, number>> = {
    'counter.format=*': 4,
    'counter.role=*': 4,
    'counterRow.kind=*': 2,
    'hint.tiers.*': 3,
    'landmark.tint=*': 7,
    'pad=*': 6,
    'pinCategory.doneWord=*': 6,
    'pinCategory.icon=*': 15,
    'reward.*': 2,
    'row.when=*': 17,
    'state.objectives=*': 3,
    'strip.icon=*': 2,
    'strip.tone=*': 2,
    'theme.colors.*': 23,
    'theme.frame=*': 3,
    'theme.headingFont=*': 1,
    'theme.tabIcons.*': 5,
    'theme.tabTitles.*': 5,
    'timeline.group=*': 2,
    'timelineEntry.pins.*': 3,
    'timelineEntry.reward.*': 2,
    'timelineEntry.shows.*': 3,
    'timelineEntry.status=*': 6,
};
