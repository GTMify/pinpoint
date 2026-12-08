import uiCss from '../../ui/styles.css?inline';
import { createRoot, type Root } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { ContentMessageSchema } from '../../lib/messages';
import { getSettings, onSettingsChanged } from '../../lib/settings';
import { App } from '../../ui/App';
import { createStore } from '../../ui/store';
import { Controller } from './controller';

const HOST_TAG = 'pinpoint-ui';
const LOADED = Symbol.for('pinpoint.content.loaded');

export default defineContentScript({
  // Registered at runtime for the enabled origins only (see background/registration.ts).
  // WXT copies `matches` into host_permissions, so it must be one of the default origins.
  matches: ['https://gtmify.io/*'],
  registration: 'runtime',
  // CSS is inlined into the shadow root (no web-accessible resources needed).
  cssInjectionMode: 'manual',

  async main(ctx) {
    const flags = globalThis as unknown as Record<symbol, boolean | undefined>;
    if (flags[LOADED]) return; // injected twice (registration + executeScript)
    flags[LOADED] = true;

    const store = createStore({ mode: 'idle', toasts: [], theme: (await getSettings()).theme });
    const isOwnUi = (el: Element): boolean =>
      el.closest(HOST_TAG) !== null || el.tagName.toLowerCase() === HOST_TAG;
    const controller = new Controller(store, isOwnUi);

    const ui = await createShadowRootUi<Root>(ctx, {
      name: HOST_TAG,
      position: 'inline',
      css: uiCss.replaceAll(':root', ':host'),
      anchor: 'html',
      append: 'last',
      isolateEvents: ['keydown', 'keyup', 'keypress', 'input', 'focusin', 'focusout', 'wheel'],
      // The host keeps WXT's `:host { all: initial !important }` reset (page CSS can't
      // restyle it); everything visible is position: fixed inside the shadow root.
      onMount(container) {
        const root = createRoot(container);
        root.render(
          <App
            store={store}
            onCancel={() => controller.cancel()}
            onChangeElement={() => controller.repick()}
          />,
        );
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();

    const unwatch = onSettingsChanged((s) => store.set({ theme: s.theme }));
    ctx.onInvalidated(() => {
      unwatch();
      controller.dispose();
      flags[LOADED] = false;
    });

    browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
      if (sender.id !== browser.runtime.id) return false;
      const parsed = ContentMessageSchema.safeParse(raw);
      if (!parsed.success) return false;
      const msg = parsed.data;
      if (msg.type === 'ping') sendResponse('pong');
      else if (msg.type === 'open') {
        void controller.open(msg.target);
        sendResponse(true);
      } else {
        controller.pick(msg.target);
        sendResponse(true);
      }
      return false;
    });
  },
});
