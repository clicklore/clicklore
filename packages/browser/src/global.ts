/**
 * Script-tag entry. Exposes `window.clicklore` and auto-initialises from data attributes:
 *
 *   <script src="https://your-host/sdk/clicklore.js" data-key="cl_..." defer></script>
 *
 * Optional: `data-host` (defaults to the script's origin), `data-mask-all-text`,
 * `data-capture-input-values`, `data-require-consent`, `data-debug`.
 */
import { init } from './index';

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
