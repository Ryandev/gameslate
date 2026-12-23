import type { ComponentProps } from 'react';
import { ConsentAnswers } from './ConsentAnswersList.js';
import { PluginsSection } from './PluginsSection.js';

/* The Plugins card's body: the plugins, and what the player answered about reading each game
 * (SETTINGS-119), which the PC tells only a screen that may change settings. */
export function PluginsCard(props: Omit<ComponentProps<typeof PluginsSection>, 'answers'>) {
    return <PluginsSection {...props} answers={<ConsentAnswers />} />;
}
