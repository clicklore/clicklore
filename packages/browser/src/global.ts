/**
 * Script-tag entry. Exposes `window.clicklore` and auto-initialises from data attributes:
 *
 *   <script src="https://your-host/sdk/clicklore.js" data-key="cl_..." defer></script>
 *
 * Optional: `data-host` (defaults to the script's origin), `data-mask-all-text`,
 * `data-capture-input-values`, `data-require-consent`, `data-debug`.
 */
import { type ClickloreApi, clicklore, init } from './index';
import { safe } from './safe';

export * from './index';

const script = document.currentScript as HTMLScriptElement | null;
const key = script?.dataset.key;
if (script && key) {
  const d = script.dataset;
  init({
    projectKey: key,
    host: d.host ?? new URL(script.src, location.href).origin,
    maskAllText: d.maskAllText !== undefined,
    captureInputValues: d.captureInputValues !== undefined,
    requireConsent: d.requireConsent !== undefined,
    debug: d.debug !== undefined,
  });
}

// The IIFE replaces the stub after this module finishes evaluating.
type Stub = { clicklore?: { q?: Array<(api: ClickloreApi) => void> } };
const queue = (window as Window & Stub).clicklore?.q;
if (Array.isArray(queue)) for (const call of queue.splice(0)) safe(call)(clicklore);
