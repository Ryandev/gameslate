/* Settings → Chat AI, step 3: the model, from the provider's own list (SETTINGS-15, 835). */
import { useState } from 'react';
import type { ModelPrice } from '../ai/ai-prices.js';
import { AI_KIND_INFO, type AiKind, type LlmSettings } from '../ai/ai-settings.js';
import {
    dollarsForQuestions,
    listedAs,
    modelName,
    suggestedIn,
    type AskedModel,
} from '../ai/ai-models.js';
import { providerName } from '../ai/ai-busy.js';
import { dollarsAs } from '../ai/llm-estimate.js';
import type { ModelList } from '../ai/llm-stream.js';
import { ChoiceRows, type ChoiceMade, type ChoiceOption } from './ChoiceRows.js';

const PRICED_QUESTIONS = 100;

/** What a model costs, for a suggestion with no approved words of its own. */
const costLine = (asked: AskedModel, price: ModelPrice): string =>
    `${dollarsAs('About', dollarsForQuestions(PRICED_QUESTIONS, asked, price))} for ${PRICED_QUESTIONS} questions`;

type PriceOf = (model: string) => ModelPrice | null;

/** The chosen model's own row, which says so when the list doesn't have it. */
function chosenRow(
    { kind, ids }: { kind: AiKind; ids: readonly string[] },
    chosen: string,
): ChoiceOption<string> {
    const own = { value: chosen, label: modelName(kind, chosen) };
    if (listedAs(kind, ids, chosen) !== undefined) return own;
    const whose = AI_KIND_INFO[kind].editableAddress ? 'your AI server' : providerName(kind);
    return { ...own, help: `Not in ${whose}'s list now` };
}

/** The suggested rows, and the chosen model's own when it isn't one of them. */
function suggestedRows(
    list: { kind: AiKind; ids: readonly string[] },
    chosen: string,
    priceOf: PriceOf,
): ChoiceOption<string>[] {
    const rows = suggestedIn(list.kind, list.ids).map(m => {
        const price = priceOf(m.id);
        const help = m.says ?? (price === null ? undefined : costLine(m, price));
        return { value: m.id, label: m.name, ...(help === undefined ? {} : { help }) };
    });
    if (rows.length === 0 || chosen === '' || rows.some(r => r.value === chosen)) return rows;
    return [...rows, chosenRow(list, chosen)];
}

interface RowsProps {
    labelledBy: string;
    chosen: string;
    onChange: (model: string, how: ChoiceMade) => void;
    onKeep: () => void;
}

/** Every model the provider lists, as rows, narrowed by what is typed; above them the chosen one
 * when the list doesn't have it. */
function AllModels({ kind, ids, ...rows }: RowsProps & { kind: AiKind; ids: readonly string[] }) {
    const [filter, setFilter] = useState('');
    const words = filter.trim().toLowerCase();
    const { chosen } = rows;
    const missing =
        chosen !== '' && !ids.includes(chosen) ? [chosenRow({ kind, ids }, chosen)] : [];
    const all = [...missing, ...ids.map(id => ({ value: id, label: id }))];
    const shown = all.filter(row => row.value.toLowerCase().includes(words));
    return (
        <>
            <input
                className="fm-input"
                type="search"
                autoCapitalize="off"
                spellCheck={false}
                aria-label="Find a model"
                placeholder="Find a model"
                value={filter}
                onChange={e => setFilter(e.currentTarget.value)}
            />
            {shown.length === 0 ? (
                <p className="ai-small" role="status">
                    No model has that in its name.
                </p>
            ) : (
                <div className="ai-all-models">
                    <ChoiceRows
                        look="settings"
                        options={shown}
                        labelledBy={rows.labelledBy}
                        value={chosen}
                        onChange={rows.onChange}
                        onKeep={rows.onKeep}
                    />
                </div>
            )}
        </>
    );
}

/** The one case a name is typed (SETTINGS-15): there is no list to pick from. */
function TypedModel(props: {
    model: string;
    why: string | null;
    onModel: ModelFieldsProps['onModel'];
    onKeep: () => void;
}) {
    return (
        <label className="ai-field">
            <span className="visually-hidden">Model</span>
            <input
                className="fm-input"
                type="text"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="Type the model's name"
                value={props.model}
                onChange={e => props.onModel(e.currentTarget.value, 'passed')}
                onKeyDown={e => {
                    if (e.key !== 'Enter') return;
                    /* used here: the same press must not reach what gets the focus (SETTINGS-838) */
                    e.preventDefault();
                    props.onKeep();
                }}
            />
            <span className="ai-field-note">
                There is no list to pick from{props.why === null ? '.' : `: ${props.why}`}
            </span>
        </label>
    );
}

export interface ModelFieldsProps {
    settings: LlmSettings;
    models: ModelList | null;
    labelledBy: string;
    priceOf: PriceOf;
    /** a row picked or passed, or a name typed (`passed`: there may be more of it to come) */
    onModel: (model: string, how: ChoiceMade) => void;
    onKeep: () => void;
}

export function ModelFields(props: ModelFieldsProps) {
    const { settings: s, models, labelledBy, onModel, onKeep } = props;
    const [all, setAll] = useState(false);
    if (models === null) return <p className="ai-small">Getting the list…</p>;
    if (models.kind === 'unlisted' || models.ids.length === 0) {
        const why = models.kind === 'unlisted' ? models.reason : null;
        return <TypedModel model={s.model} why={why} onModel={onModel} onKeep={onKeep} />;
    }
    const { ids } = models;
    const chosen = listedAs(s.kind, ids, s.model) ?? s.model.trim();
    const rows = suggestedRows({ kind: s.kind, ids }, chosen, props.priceOf);
    if (!all && rows.length > 0) {
        return (
            <>
                <ChoiceRows
                    labelledBy={labelledBy}
                    look="settings"
                    options={rows}
                    value={chosen}
                    onChange={onModel}
                    onKeep={onKeep}
                />
                <button type="button" className="text-link-btn" onClick={() => setAll(true)}>
                    Show all models
                </button>
            </>
        );
    }
    return (
        <>
            <AllModels
                labelledBy={labelledBy}
                kind={s.kind}
                ids={ids}
                chosen={chosen}
                onKeep={onKeep}
                onChange={(model, how) => {
                    onModel(model, how);
                    if (how === 'picked') setAll(false);
                }}
            />
            {rows.length > 0 && (
                <button type="button" className="text-link-btn" onClick={() => setAll(false)}>
                    Show fewer
                </button>
            )}
        </>
    );
}
