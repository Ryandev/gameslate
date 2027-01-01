/* Every sheet the app draws with, in the order that decides which rule wins. Both entries, the PC's
 * (`main.tsx`) and the website demo's (`demo/main.tsx`), import this file and no app sheet of their
 * own (DEMO-80): each once had its list, and the demo's Settings was drawn with no sheet. */
import './styles.css';
import './widgets/guide.css';
import './widgets/step-pictures.css';
import './manual/manual.css';
import './pad/pad.css';
import './panels/settings-shell.css';
import './panels/ai-setup.css';
import './panels/settings-plugins.css';
import './panels/needs-you.css';
import './panels/file-groups.css';
import './panels/settings-share.css';
