import {
    PackViewsSchema,
    STATE_LIMITS,
    schemaPathShape,
    type LocationNames,
    type MissionLabels,
    type PackViewContext,
    type PackViews,
    type PluginFaultKind,
} from '../index.js';
import { parseOutput } from './sandbox-problems.js';

/* the daemon always passes a context; a caller without one (a test) means no labels */
export const labelsOf = (context: PackViewContext | undefined): MissionLabels =>
    context?.missionLabels ?? {};
export const locationNamesOf = (context: PackViewContext | undefined): LocationNames =>
    context?.locationNames ?? {};

/** What a pack's `views` call returned, checked; `fault` records what is wrong with it. */
export function viewsFrom(
    raw: unknown,
    fault: (kind: PluginFaultKind, message: string, path?: string) => Error,
): PackViews {
    if (typeof raw !== 'string') throw fault('unparseable-output', 'views returned no text');
    if (raw.length > STATE_LIMITS.viewsJsonChars) {
        throw fault(
            'oversized-output',
            `views of ${raw.length} characters of JSON, over the limit of ${STATE_LIMITS.viewsJsonChars}`,
        );
    }
    const json = parseOutput(raw);
    if (!json.ok) throw fault('unparseable-output', 'views that are not JSON');
    const parsed = PackViewsSchema.safeParse(json.value);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw fault(
            'invalid-views',
            `invalid views (${issue?.path.join('.')}: ${issue?.message})`,
            issue ? schemaPathShape(PackViewsSchema, issue.path) : undefined,
        );
    }
    return parsed.data;
}
