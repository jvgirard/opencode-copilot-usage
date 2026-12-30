import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const stateHome = await mkdtemp(join(tmpdir(), "copilot-usage-server-test-"));
process.env.XDG_STATE_HOME = stateHome;
const { default: plugin } = await import("../dist/index.js");

after(async () => {
  await rm(stateHome, { recursive: true, force: true });
});

async function setup(credential) {
  const registered = { disposed: false, commands: [] };
  const cleanup = await plugin.setup({
    integration: {
      connection: {
        active: async () => (credential ? { id: "connection" } : undefined),
        resolve: async () => credential,
      },
    },
    rpc: {
      register: async (definition, handlers) => {
        Object.assign(registered, { definition, handlers });
        return { dispose: async () => (registered.disposed = true) };
      },
    },
    command: { transform: async (apply) => apply({ add: (command) => registered.commands.push(command) }) },
    session: {},
  });
  return { ...registered, registered, cleanup };
}

describe("server plugin", { concurrency: false }, () => {
  it("answers the usage RPC with the numbers and never the credential", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ quota_snapshots: { premium_interactions: { entitlement: 100, remaining: 40 } } }));
    const server = await setup({ type: "oauth", refresh: "secret-token" });
    try {
      assert.equal(server.definition.id, "copilot-usage");
      const result = await server.handlers.usage({});
      assert.deepEqual(result, { state: "ready", usage: { used: 60, quota: 100, remaining: 40, percentage: 60 } });
      assert.equal(JSON.stringify(result).includes("secret-token"), false);
    } finally {
      globalThis.fetch = originalFetch;
      server.cleanup();
    }
    assert.equal(server.registered.disposed, true);
  });

  it("reports a missing or unsupported connection", async () => {
    for (const [credential, state] of [[undefined, "missing-auth"], [{ type: "key" }, "unsupported-auth"]]) {
      const server = await setup(credential);
      try {
        assert.deepEqual(await server.handlers.usage({}), { state });
      } finally {
        server.cleanup();
      }
    }
  });
});
