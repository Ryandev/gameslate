/* Settings → Chat AI, step 4: the most the AI may use (SETTINGS-34 to 39, 836). Limits are kept in
 * tokens and enforced at the request door (ai-settings.ts); the questions here are only a way to
 * choose one. */
import { useEffect, useRef, useState } from 'react';
import { AI_KIND_INFO, limitExempt, type LlmSettings } from '../ai/ai-settings.js';
import { dollarsForQuestions, tokensForQuestions, type AskedModel } from '../ai/ai-models.js';
import {
    dollarsAs,
    estimateMix,
    limitEstimateLine,
    type FastReplies,
    type PriceLookup,
} from '../ai/llm-estimate.js';
import { formatCount, type LimitPeriod, type UsageRecord } from '../ai/llm-usage.js';
import { ChoiceRows, type ChoiceMade, type ChoiceOption } from './ChoiceRows.js';

/** What a limit field holds: nothing chosen, a limit, or something that isn't one. */
export type LimitInput =
    { kind: 'empty' } | { kind: 'limit'; tokens: number } | { kind: 'refused' };

/** SETTINGS-35: a whole number of tokens above 0 (spaces and commas allowed); empty is "not
 * chosen", never "unlimited"; anything else is refused. */
export function parseLimitInput(raw: string): LimitInput {
    const text = raw.replace(/[\s,]/g, '');
    if (!text) return { kind: 'empty' };
    if (!/^\d+$/.test(text)) return { kind: 'refused' };
    const n = Number(text);
    return Number.isSafeInteger(n) && n > 0 ? { kind: 'limit', tokens: n } : { kind: 'refused' };
}

const tokensOf = (input: LimitInput) => (input.kind === 'limit' ? input.tokens : undefined);
const REFUSED_WORDS = 'A limit is a whole number of tokens, more than 0.';

/** One limit field: what's typed stays as typed, and only a valid limit reaches the settings. */
function LimitField(props: {
    label: string;
    value: number | undefined;
    required: boolean;
    placeholder: string;
    estimate: string | null;
    onChange: (tokens: number | undefined) => void;
    onEnter: () => void;
}) {
    const [draft, setDraft] = useState(props.value?.toString() ?? '');
    const input = parseLimitInput(draft);
    const { value } = props;
    /* a change from elsewhere (another type keeps the limits) shows in the field */
    useEffect(() => {
        setDraft(prev =>
            tokensOf(parseLimitInput(prev)) === value ? prev : (value?.toString() ?? ''),
        );
    }, [value]);
    const refused = input.kind === 'refused';
    return (
        <label className="ai-field ai-limit">
            <span>{props.label}</span>
            <input
                className="fm-input"
                type="text"
                inputMode="numeric"
                placeholder={props.placeholder}
                aria-required={props.required}
                aria-invalid={refused}
                value={draft}
                onChange={e => {
                    setDraft(e.currentTarget.value);
                    props.onChange(tokensOf(parseLimitInput(e.currentTarget.value)));
                }}
                onKeyDown={e => {
                    if (e.key !== 'Enter' || input.kind !== 'limit') return;
                    /* used here: the same press must not reach what gets the focus (SETTINGS-838) */
                    e.preventDefault();
                    props.onEnter();
                }}
            />
            {refused && <span className="ai-field-note is-error">{REFUSED_WORDS}</span>}
            {!refused && props.estimate && <span className="ai-field-note">{props.estimate}</span>}
        </label>
    );
}

type Limits = Pick<LlmSettings, 'tokensPerDay' | 'tokensPerMonth'>;
type Preset = 'fifty' | 'twoHundred';
type LimitChoice = Preset | 'own';
const QUESTIONS: Record<Preset, number> = { fifty: 50, twoHundred: 200 };
const PRESETS: readonly Preset[] = ['fifty', 'twoHundred'];

/** The preset a daily limit is, if it is one for the chosen model. */
const presetOf = (s: AskedModel & Limits): Preset | undefined =>
    PRESETS.find(p => tokensForQuestions(QUESTIONS[p], s) === s.tokensPerDay);

/** The finished step's line: the limits as the player chose them. */
export function limitSummary(s: AskedModel & Limits): { label: string; value: string } {
    const { tokensPerDay: day, tokensPerMonth: month } = s;
    const preset = presetOf(s);
    const daily =
        preset !== undefined
            ? `About ${QUESTIONS[preset]} questions`
            : day !== undefined
              ? `${formatCount(day)} tokens`
              : null;
    const monthly = month === undefined ? null : `${formatCount(month)} tokens`;
    if (daily === null)
        return monthly === null
            ? { label: 'Daily limit', value: 'None needed' }
            : { label: 'Monthly limit', value: monthly };
    return {
        label: 'Daily limit',
        value: monthly === null ? daily : `${daily}, and ${monthly} a month`,
    };
}

/** What so many questions cost at most, at the chosen model's price or, with Fast AI responses on,
 * the dearer of the two; none without every price. */
function costOf(questions: number, asked: AskedModel, prices: Prices): string | undefined {
    const { lookup, fast } = prices;
    if (lookup.kind !== 'price') return undefined;
    if (fast !== undefined && fast.lookup.kind !== 'price') return undefined;
    const dollars = Math.max(
        dollarsForQuestions(questions, asked, lookup.price),
        fast?.lookup.kind === 'price'
            ? dollarsForQuestions(questions, { ...asked, model: fast.model }, fast.lookup.price)
            : 0,
    );
    return dollars === 0 ? 'No charge' : dollarsAs('Up to about', dollars);
}

const optionsFor = (asked: AskedModel, prices: Prices): ChoiceOption<LimitChoice>[] => [
    ...PRESETS.map(p => {
        const help = costOf(QUESTIONS[p], asked, prices);
        return {
            value: p,
            label: `About ${QUESTIONS[p]} questions`,
            ...(help === undefined ? {} : { help }),
        };
    }),
    { value: 'own' as const, label: 'Set my own limit' },
];

interface Prices {
    lookup: PriceLookup;
    /** Fast AI responses' model and price, while they are on (SETTINGS-37) */
    fast: FastReplies | undefined;
}

export interface LimitFieldsProps extends Prices {
    settings: LlmSettings;
    usage: UsageRecord;
    required: boolean;
    pageHost: string | undefined;
    labelledBy: string;
    /** `passed`: more may be typed, or another row be on its way */
    onLimits: (limits: Limits, how: ChoiceMade) => void;
    onKeep: () => void;
}

/** The daily and monthly limit in tokens, each with its estimate in dollars. */
function OwnLimits(props: LimitFieldsProps) {
    const { settings: s, required } = props;
    const mix = estimateMix(props.usage, s);
    const field = (label: string, key: keyof Limits, period: LimitPeriod) => (
        <LimitField
            label={label}
            value={s[key]}
            required={required}
            placeholder={limitExempt(s, props.pageHost) ? 'No limit' : 'Not chosen'}
            estimate={limitEstimateLine(
                s,
                {
                    period,
                    limit: s[key],
                    ...(props.fast === undefined ? {} : { fast: props.fast }),
                },
                props.lookup,
                mix,
            )}
            onChange={tokens =>
                props.onLimits(
                    {
                        tokensPerDay: s.tokensPerDay,
                        tokensPerMonth: s.tokensPerMonth,
                        [key]: tokens,
                    },
                    'passed',
                )
            }
            onEnter={props.onKeep}
        />
    );
    return (
        <div className="ai-limits">
            {required && (
                <p className="ai-usage-line is-quiet" role="status">
                    One limit is enough, daily or monthly: chat sends nothing until one is set.
                </p>
            )}
            {field('Daily limit (tokens)', 'tokensPerDay', 'day')}
            {field('Monthly limit (tokens)', 'tokensPerMonth', 'month')}
        </div>
    );
}

/** Why no limit is needed, or why one is for a "local" server off the home network, which may be a
 * paid proxy (SETTINGS-34). */
function WhyLimit({ settings: s, pageHost }: Pick<LimitFieldsProps, 'settings' | 'pageHost'>) {
    const { noCharge } = AI_KIND_INFO[s.kind];
    if (noCharge === undefined) return null;
    return (
        <p className="ai-usage-line is-quiet">
            {limitExempt(s, pageHost)
                ? `No limit needed. ${noCharge}`
                : "This address isn't on your own machine or network, so it may charge."}
        </p>
    );
}

export function LimitFields(props: LimitFieldsProps) {
    const { settings: s, onLimits } = props;
    const { tokensPerDay, tokensPerMonth } = s;
    const [own, setOwn] = useState(false);
    /* the limits as they were when the step opened: "Set my own" starts from those, never from a
     * preset an arrow key passed on the way to it, which nobody chose (SETTINGS-34) */
    const before = useRef<Limits>({ tokensPerDay, tokensPerMonth });
    const isSet = tokensPerDay !== undefined || tokensPerMonth !== undefined;
    const chosen: LimitChoice | null = own ? 'own' : (presetOf(s) ?? (isSet ? 'own' : null));
    const choose = (choice: LimitChoice, how: ChoiceMade) => {
        setOwn(choice === 'own');
        if (choice === 'own') onLimits(before.current, 'passed');
        else
            onLimits(
                { tokensPerDay: tokensForQuestions(QUESTIONS[choice], s), tokensPerMonth },
                how,
            );
    };
    return (
        <>
            <WhyLimit settings={s} pageHost={props.pageHost} />
            <ChoiceRows
                labelledBy={props.labelledBy}
                look="settings"
                options={optionsFor(s, props)}
                value={chosen}
                onChange={choose}
                onKeep={chosen === 'own' ? undefined : props.onKeep}
            />
            {chosen === 'own' && <OwnLimits {...props} />}
        </>
    );
}
