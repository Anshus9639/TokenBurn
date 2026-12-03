import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import type { ActionState } from "@/lib/actions/types";

// The component uses React DOM and sonner, so give it a real (jsdom) document before
// importing the client module.
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
const win = dom.window;
for (const [key, value] of Object.entries({
  window: win,
  document: win.document,
  navigator: win.navigator,
  HTMLElement: win.HTMLElement,
  HTMLFormElement: win.HTMLFormElement,
  HTMLInputElement: win.HTMLInputElement,
  FormData: win.FormData,
  Node: win.Node,
  Event: win.Event,
  MouseEvent: win.MouseEvent,
})) {
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = `tb_live_${"a".repeat(48)}`;

type DeferredAction = {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  resolve: (state: ActionState) => void;
  calls: FormData[];
};

function createDeferredAction(): DeferredAction {
  let resolve!: (state: ActionState) => void;
  const calls: FormData[] = [];
  return {
    action: (_prev, formData) => {
      calls.push(formData);
      return new Promise<ActionState>((settle) => {
        resolve = settle;
      });
    },
    resolve: (state) => resolve(state),
    calls,
  };
}

function button(container: HTMLElement, label: string) {
  return Array.from(container.querySelectorAll("button")).find((item) =>
    item.textContent?.includes(label),
  );
}

describe("API key one-time display", () => {
  let React: typeof import("react");
  let createRoot: typeof import("react-dom/client").createRoot;
  let ApiKeyFormView: typeof import("@/components/api-key-form").ApiKeyFormView;

  before(async () => {
    React = await import("react");
    ({ createRoot } = await import("react-dom/client"));
    ({ ApiKeyFormView } = await import("@/components/api-key-form"));
  });

  after(() => {
    dom.window.close();
  });

  async function mount(deferred: DeferredAction, refresh: () => void) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await React.act(async () => {
      root.render(
        React.createElement(ApiKeyFormView, {
          projectId: "project-1",
          environments: [],
          action: deferred.action,
          refresh,
        }),
      );
    });
    return { container, root };
  }

  async function submit(container: HTMLElement) {
    const form = container.querySelector("form");
    assert.ok(form);
    await React.act(async () => {
      form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
  }

  it("shows the token after creation, keeps it through copy, and refreshes only on dismiss", async () => {
    const deferred = createDeferredAction();
    let refreshes = 0;
    const { container } = await mount(deferred, () => {
      refreshes += 1;
    });

    const input = container.querySelector<HTMLInputElement>('input[name="name"]');
    assert.ok(input);
    input.value = "production deploy";

    await submit(container);
    assert.equal(deferred.calls.length, 1, "the form action should be invoked");

    await React.act(async () => {
      deferred.resolve({
        ok: true,
        message: "API key created. Copy it now — it is shown once.",
        data: { id: "key-1", token: TOKEN, prefix: TOKEN.slice(0, 11) },
      });
      await Promise.resolve();
    });

    assert.ok(container.textContent?.includes(TOKEN), "the one-time token must be visible");
    assert.ok(container.querySelector('[role="status"]'), "the one-time panel must be announced");
    assert.equal(button(container, "Create key")?.disabled, true, "creation must be locked while the token is visible");
    assert.equal(refreshes, 0, "the list must not refresh before the token is dismissed");

    const clipboard: { value?: string } = {};
    Object.defineProperty(win.navigator, "clipboard", {
      value: { writeText: async (value: string) => { clipboard.value = value; } },
      configurable: true,
    });
    await React.act(async () => {
      button(container, "Copy key")?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    assert.equal(clipboard.value, TOKEN);
    assert.ok(container.textContent?.includes(TOKEN), "copying must not dismiss the token");

    await React.act(async () => {
      button(container, "Done")?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    assert.equal(refreshes, 1, "dismissing must refresh the key list");
    assert.ok(!container.textContent?.includes(TOKEN), "the token must disappear after dismissal");

    assert.equal(win.localStorage.length, 0);
    assert.equal(win.sessionStorage.length, 0);
    assert.equal(win.document.cookie, "");
  });

  it("does not display a token when creation fails", async () => {
    const deferred = createDeferredAction();
    let refreshes = 0;
    const { container } = await mount(deferred, () => {
      refreshes += 1;
    });

    await submit(container);
    await React.act(async () => {
      deferred.resolve({ error: "Could not create the API key." });
      await Promise.resolve();
    });

    assert.equal(container.querySelector('[role="status"]'), null);
    assert.equal(button(container, "Done"), undefined);
    assert.equal(refreshes, 0);
    assert.equal(button(container, "Create key")?.disabled, false);
  });
});
