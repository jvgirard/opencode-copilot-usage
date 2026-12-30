import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../gui/init.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

const flush = () => new Promise((resolve) => setImmediate(resolve));
const usageOf = (used) => ({ used, quota: 100, remaining: 100 - used, percentage: used });

const signal = () => {
  const listeners = [];
  let version = 0;
  return {
    Connect: (listener) => listeners.push(listener),
    Fire: (value) => (version++, listeners.forEach((listener) => listener(value))),
    Version: () => version,
  };
};

// Runs the desktop plugin against a fake host that records what it asks for.
function load({ used = 50, provider = "github-copilot", state = "ready", models = [], picks = [] } = {}) {
  const host = { used, provider, state, rpc: 0, toasts: [], dialogs: [], selected: [], commands: {}, alerted: 0 };
  const event = signal();
  let tick;
  const services = {
    Server: {
      RpcAsync: async () => {
        host.rpc++;
        const output = host.state === "ready" ? { state: "ready", usage: usageOf(host.used) } : { state: host.state };
        return { ok: true, status: 200, json: { output } };
      },
      RequestAsync: async () => ({ ok: true, status: 200, json: { data: models } }),
      OnEvent: () => event,
      EncodeUri: encodeURIComponent,
    },
    Composer: {
      Model: () => (host.provider ? { providerId: host.provider, modelId: "current" } : null),
      Directory: () => "/project",
      SetModel: (...args) => host.selected.push(args),
    },
    Sessions: { Get: (id) => ({ providerId: id === "other" ? "anthropic" : "github-copilot" }) },
    Dialog: { SelectAsync: async (spec) => (host.dialogs.push(spec), picks.shift() ?? null) },
    Toast: { Show: (spec) => host.toasts.push(spec.title), Info: () => {}, Error: () => {} },
    Store: { Value: () => ({ Get: () => host.alerted, Set: (value) => (host.alerted = value) }) },
  };
  const contribution = { Refresh: () => {} };
  const ctx = {
    GetService: (name) => services[name],
    CreateSignal: signal,
    AddComposerPill: (spec) => ((host.pill = spec), contribution),
    AddSlot: (spec) => ((host.slot = spec), contribution),
    AddCommand: (spec) => ((host.commands[spec.id] = spec), contribution),
  };
  const modules = { "@opencode/plugin": { defineWindow: (setup) => setup }, "@opencode/ui": {} };
  const module = { exports: {} };
  const task = { spawn: (run) => void run(), wait: () => new Promise(() => {}) };
  new Function("require", "module", "exports", "task", "setInterval", code)(
    (id) => modules[id], module, module.exports, task, (run) => (tick = run),
  );
  module.exports.default(ctx);

  host.show = (sessionId = "s") => host.pill.show({ sessionId, directory: "/project" });
  host.respond = async (sessionID) => (event.Fire({ data: { sessionID } }), await flush());
  host.tick = () => tick();
  return host;
}

describe("desktop plugin", () => {
  it("shows the usage in the pill with a tone by level", async () => {
    for (const [used, tone] of [[50, "accent"], [80, "warning"], [95, "danger"]]) {
      const host = load({ used });
      assert.equal(host.show().label, "Copilot: loading");
      await flush();
      assert.deepEqual(host.show(), {
        label: `Copilot ${used}% • ${100 - used} left`,
        title: "Copilot AI credits",
        tone,
      });
    }
  });

  it("hides the pill and skips the request for other providers", async () => {
    const host = load({ provider: "anthropic" });
    assert.equal(host.show(), null);
    await host.respond("other");
    assert.equal(host.rpc, 0);
  });

  it("refreshes after a Copilot response", async () => {
    const host = load();
    host.show();
    await flush();
    host.used = 51;
    await host.respond("s");
    assert.equal(host.show().label, "Copilot 51% • 49 left");
  });

  it("warns once per threshold and arms again when the usage drops", async () => {
    const host = load({ used: 76 });
    const refresh = () => host.commands.refresh.run();
    await refresh();
    await refresh();
    host.used = 91;
    await refresh();
    host.used = 1;
    await refresh();
    host.used = 80;
    await refresh();
    assert.deepEqual(host.toasts, [75, 90, 75].map((level) => `Copilot AI credits above ${level}%`));
  });

  it("keeps the last value as stale on failure and clears it on disconnect", async () => {
    const host = load();
    host.show();
    await flush();
    host.state = "unavailable";
    await host.commands.refresh.run();
    assert.equal(host.show().label, "Copilot 50% • 50 left • stale");
    host.state = "missing-auth";
    await host.commands.refresh.run();
    assert.equal(host.show().label, "Copilot: unavailable");
  });

  it("lists Copilot models cheapest first and switches model and effort", async () => {
    const entry = (id, output, providerID = "github-copilot", variants) => ({
      id, providerID, name: id, variants, cost: [{ input: 1, output, cache: { read: 0.1 } }],
    });
    const host = load({
      models: [entry("big", 30), entry("small", 5, "github-copilot", [{ id: "high" }]), entry("x", 1, "anthropic")],
      picks: ["github-copilot/small", "high"],
    });
    await host.commands.models.run();
    assert.deepEqual(host.dialogs[0].options.map((option) => option.label), ["small", "big"]);
    assert.equal(host.dialogs[0].options[0].description, "in 100 • out 500 • cache 10");
    assert.deepEqual(host.selected, [["github-copilot", "small", "high"]]);
  });

  it("does not switch when a dialog is cancelled", async () => {
    const models = [{ id: "a", providerID: "github-copilot", cost: [{ input: 1, output: 1 }], variants: [{ id: "low" }] }];
    for (const picks of [[], ["github-copilot/a"]]) {
      const host = load({ models, picks });
      await host.commands.models.run();
      assert.deepEqual(host.selected, []);
    }
  });
});
