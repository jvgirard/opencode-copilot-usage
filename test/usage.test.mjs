import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const stateHome = await mkdtemp(join(tmpdir(), "copilot-usage-test-"));
process.env.XDG_STATE_HOME = stateHome;

const {
  consumeUsageRefreshRequest,
  fetchCopilotUsage,
  formatSnapshotAge,
  readUsageSnapshot,
  requestUsageRefresh,
  writeUsageSnapshot,
} = await import("../dist/usage.js");

const stateDir = join(stateHome, "opencode-copilot-usage");
const snapshotPath = join(stateDir, "usage.json");
const readySnapshot = {
  state: "ready",
  updatedAt: Date.now(),
  usage: { used: 25, quota: 100, remaining: 75, percentage: 25 },
};

after(async () => {
  await rm(stateHome, { recursive: true, force: true });
});

describe("usage snapshot", { concurrency: false }, () => {
  beforeEach(async () => {
    await rm(stateDir, { recursive: true, force: true });
  });

  it("writes snapshots atomically with private permissions", async () => {
    await writeUsageSnapshot(readySnapshot);

    assert.deepEqual(await readUsageSnapshot(), readySnapshot);
    assert.equal((await stat(stateDir)).mode & 0o777, 0o700);
    assert.equal((await stat(snapshotPath)).mode & 0o777, 0o600);
    assert.deepEqual(await readdir(stateDir), ["usage.json"]);
  });

  it("preserves the last good value while refreshing or after a failed fetch", async () => {
    await writeUsageSnapshot(readySnapshot);
    await Promise.all([
      writeUsageSnapshot({ state: "loading", updatedAt: readySnapshot.updatedAt + 1 }),
      writeUsageSnapshot({ state: "unavailable", updatedAt: readySnapshot.updatedAt + 2 }),
    ]);

    assert.deepEqual(await readUsageSnapshot(), {
      ...readySnapshot,
      refreshFailedAt: readySnapshot.updatedAt + 2,
    });
  });

  it("records a failed refresh on the last good value and clears it after a success", async () => {
    await writeUsageSnapshot(readySnapshot);
    await writeUsageSnapshot({ state: "unavailable", updatedAt: readySnapshot.updatedAt + 5 });

    const failed = await readUsageSnapshot();
    assert.equal(failed.state, "ready");
    assert.deepEqual(failed.usage, readySnapshot.usage);
    assert.equal(failed.updatedAt, readySnapshot.updatedAt);
    assert.equal(failed.refreshFailedAt, readySnapshot.updatedAt + 5);

    const recovered = { ...readySnapshot, updatedAt: readySnapshot.updatedAt + 10 };
    await writeUsageSnapshot(recovered);
    assert.deepEqual(await readUsageSnapshot(), recovered);
  });

  it("does not record a failure from a request older than the stored value", async () => {
    const newer = { ...readySnapshot, requestStartedAt: readySnapshot.updatedAt + 10 };
    await writeUsageSnapshot(newer);
    await writeUsageSnapshot({
      state: "unavailable",
      updatedAt: readySnapshot.updatedAt + 12,
      requestStartedAt: readySnapshot.updatedAt + 5,
    });

    assert.deepEqual(await readUsageSnapshot(), newer);
  });

  it("does not let concurrent loading writes replace a successful refresh", async () => {
    const newest = { ...readySnapshot, updatedAt: readySnapshot.updatedAt + 2 };
    await Promise.all([
      writeUsageSnapshot({ state: "loading", updatedAt: readySnapshot.updatedAt + 1 }),
      writeUsageSnapshot(newest),
    ]);

    assert.deepEqual(await readUsageSnapshot(), newest);
  });

  it("does not let an earlier request overwrite a later successful result", async () => {
    const earlierRequest = {
      ...readySnapshot,
      updatedAt: readySnapshot.updatedAt + 20,
      requestStartedAt: readySnapshot.updatedAt + 1,
    };
    const laterRequest = {
      ...readySnapshot,
      updatedAt: readySnapshot.updatedAt + 10,
      requestStartedAt: readySnapshot.updatedAt + 2,
      usage: { used: 30, quota: 100, remaining: 70, percentage: 30 },
    };
    await writeUsageSnapshot(laterRequest);
    await writeUsageSnapshot(earlierRequest);

    assert.deepEqual(await readUsageSnapshot(), laterRequest);
  });

  it("records logout and unsupported authentication distinctly", async () => {
    await writeUsageSnapshot(readySnapshot);
    const loggedOut = { state: "missing-auth", updatedAt: readySnapshot.updatedAt + 1 };
    await writeUsageSnapshot(loggedOut);
    assert.deepEqual(await readUsageSnapshot(), loggedOut);

    const unsupported = { state: "unsupported-auth", updatedAt: loggedOut.updatedAt + 1 };
    await writeUsageSnapshot(unsupported);
    assert.deepEqual(await readUsageSnapshot(), unsupported);
  });

  it("ignores malformed snapshots", async () => {
    await mkdir(stateDir, { recursive: true });
    await writeFile(snapshotPath, "{not-json", { encoding: "utf8", mode: 0o600 });
    assert.equal(await readUsageSnapshot(), null);

    await writeFile(snapshotPath, JSON.stringify({ state: "ready", updatedAt: Date.now(), usage: {} }));
    assert.equal(await readUsageSnapshot(), null);
  });

  it("signals refresh requests once and discards the claimed file", async () => {
    await requestUsageRefresh();
    const consumers = await Promise.all([
      consumeUsageRefreshRequest(),
      consumeUsageRefreshRequest(),
    ]);
    assert.equal(consumers.filter(Boolean).length, 1);
    assert.equal(await consumeUsageRefreshRequest(), false);
    assert.deepEqual(await readdir(stateDir), []);
  });

  it("does not log errors that could contain a credential", async () => {
    const originalFetch = globalThis.fetch;
    const originalConsoleError = console.error;
    const logs = [];
    globalThis.fetch = async () => {
      throw new Error("sensitive-token-value");
    };
    console.error = (...values) => logs.push(values.join(" "));
    try {
      assert.equal(await fetchCopilotUsage("sensitive-token-value"), null);
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalConsoleError;
    }
    assert.equal(logs.join(" ").includes("sensitive-token-value"), false);
  });

  it("formats the age of a snapshot", () => {
    const now = 1000 + 10 * 60_000;
    assert.equal(formatSnapshotAge(now - 60_000, now), "1 minute");
    assert.equal(formatSnapshotAge(now + 1_000, now), "less than a minute");
  });
});
