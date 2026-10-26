import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

interface QuotaSnapshot {
  entitlement: number;
  remaining: number;
  unlimited: boolean;
}

interface CopilotUserResponse {
  quota_snapshots?: {
    premium_interactions?: QuotaSnapshot;
  };
}

export interface CopilotUsage {
  used: number;
  quota: number;
  remaining: number;
  percentage: number;
}

type SnapshotMetadata = { updatedAt: number; requestStartedAt?: number; refreshFailedAt?: number };

export type UsageSnapshot =
  | ({ state: "loading" } & SnapshotMetadata)
  | ({ state: "missing-auth" } & SnapshotMetadata)
  | ({ state: "unsupported-auth" } & SnapshotMetadata)
  | ({ state: "unavailable" } & SnapshotMetadata)
  | ({ state: "ready"; usage: CopilotUsage } & SnapshotMetadata);

const FETCH_TIMEOUT_MS = 10_000;
const xdgStateHome = process.env.XDG_STATE_HOME?.trim();
const STATE_HOME = xdgStateHome && isAbsolute(xdgStateHome)
  ? xdgStateHome
  : join(homedir(), ".local", "state");
const STATE_DIR = join(STATE_HOME, "opencode-copilot-usage");
const SNAPSHOT_PATH = join(STATE_DIR, "usage.json");
const SNAPSHOT_LOCK_DIR = join(STATE_DIR, "usage.lock");
const REFRESH_REQUEST_PATH = join(STATE_DIR, "refresh-request.json");
const SNAPSHOT_LOCK_STALE_MS = 30_000;
const SNAPSHOT_LOCK_WAIT_MS = 5_000;
const REFRESH_REQUEST_MAX_AGE_MS = 60_000;

function errorCode(error: unknown): string | undefined {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

async function ensureStateDir(): Promise<void> {
  await mkdir(STATE_DIR, { recursive: true, mode: 0o700 });
  await chmod(STATE_DIR, 0o700);
}

async function readSnapshotFromDisk(): Promise<UsageSnapshot | null> {
  try {
    const snapshot = JSON.parse(await readFile(SNAPSHOT_PATH, "utf8")) as Record<string, unknown>;
    if (typeof snapshot.updatedAt !== "number" || !Number.isFinite(snapshot.updatedAt)) return null;
    const metadata = {
      updatedAt: snapshot.updatedAt,
      ...(typeof snapshot.requestStartedAt === "number" && Number.isFinite(snapshot.requestStartedAt)
        ? { requestStartedAt: snapshot.requestStartedAt }
        : {}),
    };
    if (
      snapshot.state === "loading" || snapshot.state === "missing-auth" ||
      snapshot.state === "unsupported-auth" || snapshot.state === "unavailable"
    ) {
      return { state: snapshot.state, ...metadata };
    }
    if (snapshot.state === "ready" && isCopilotUsage(snapshot.usage)) {
      const refreshFailedAt = typeof snapshot.refreshFailedAt === "number" && Number.isFinite(snapshot.refreshFailedAt)
        ? { refreshFailedAt: snapshot.refreshFailedAt }
        : {};
      return { state: "ready", ...metadata, ...refreshFailedAt, usage: snapshot.usage };
    }
  } catch {
    return null;
  }
  return null;
}

async function acquireSnapshotLock(): Promise<() => Promise<void>> {
  const owner = randomUUID();
  const ownerPath = join(SNAPSHOT_LOCK_DIR, "owner");
  const deadline = Date.now() + SNAPSHOT_LOCK_WAIT_MS;

  while (true) {
    try {
      await mkdir(SNAPSHOT_LOCK_DIR, { mode: 0o700 });
      try {
        await writeFile(ownerPath, owner, { encoding: "utf8", mode: 0o600, flag: "wx" });
      } catch (error) {
        await rm(SNAPSHOT_LOCK_DIR, { recursive: true, force: true });
        throw error;
      }

      return async () => {
        try {
          if ((await readFile(ownerPath, "utf8")) === owner) {
            await rm(SNAPSHOT_LOCK_DIR, { recursive: true, force: true });
          }
        } catch {
          // Best effort: another process may have reclaimed a stale lock.
        }
      };
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;

      try {
        const lock = await stat(SNAPSHOT_LOCK_DIR);
        if (Date.now() - lock.mtimeMs > SNAPSHOT_LOCK_STALE_MS) {
          await rm(SNAPSHOT_LOCK_DIR, { recursive: true, force: true });
          continue;
        }
      } catch (lockError) {
        if (errorCode(lockError) === "ENOENT") continue;
        throw lockError;
      }

      if (Date.now() >= deadline) throw new Error("Timed out waiting for the usage snapshot lock");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}

export async function writeUsageSnapshot(snapshot: UsageSnapshot): Promise<void> {
  let releaseLock: (() => Promise<void>) | undefined;
  try {
    await ensureStateDir();
    releaseLock = await acquireSnapshotLock();

    const current = await readSnapshotFromDisk();
    const currentRequestStartedAt = current?.requestStartedAt ?? current?.updatedAt;
    const incomingRequestStartedAt = snapshot.requestStartedAt ?? snapshot.updatedAt;
    let toWrite: UsageSnapshot = snapshot;
    if (snapshot.state === "ready") {
      // A successful result is more useful than a newer in-progress or failed attempt.
      // Do not, however, let an older request undo a newer successful result or logout.
      if (
        (current?.state === "ready" || current?.state === "missing-auth" || current?.state === "unsupported-auth") &&
        currentRequestStartedAt !== undefined &&
        currentRequestStartedAt > incomingRequestStartedAt
      ) return;
    } else {
      if (current?.state === "ready" && snapshot.state === "loading") return;
      if (current?.state === "ready" && snapshot.state === "unavailable") {
        // Keep the last good value, but record that the latest refresh failed so it can be marked stale.
        if (currentRequestStartedAt !== undefined && currentRequestStartedAt > incomingRequestStartedAt) return;
        toWrite = { ...current, refreshFailedAt: snapshot.updatedAt };
      } else if (currentRequestStartedAt !== undefined && currentRequestStartedAt > incomingRequestStartedAt) return;
    }

    const temporaryPath = join(STATE_DIR, `usage.${process.pid}.${randomUUID()}.tmp`);
    try {
      await writeFile(temporaryPath, JSON.stringify(toWrite), {
        encoding: "utf8",
        mode: 0o600,
        flag: "wx",
      });
      await rename(temporaryPath, SNAPSHOT_PATH);
    } finally {
      await rm(temporaryPath, { force: true }).catch(() => {});
    }
  } catch {
    // Keep errors generic so filesystem details or credential data are never logged.
    console.error("[copilot-usage] Failed to save the usage snapshot");
  } finally {
    await releaseLock?.();
  }
}

function isCopilotUsage(value: unknown): value is CopilotUsage {
  if (!value || typeof value !== "object") return false;
  const usage = value as Record<string, unknown>;
  return (
    typeof usage.used === "number" && Number.isFinite(usage.used) &&
    typeof usage.quota === "number" && Number.isFinite(usage.quota) &&
    typeof usage.remaining === "number" && Number.isFinite(usage.remaining) &&
    typeof usage.percentage === "number" && Number.isFinite(usage.percentage)
  );
}

export async function readUsageSnapshot(): Promise<UsageSnapshot | null> {
  return readSnapshotFromDisk();
}

export function formatSnapshotAge(updatedAt: number, now = Date.now()): string {
  const elapsedMs = Math.max(0, now - updatedAt);
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

export async function requestUsageRefresh(): Promise<void> {
  await ensureStateDir();
  const temporaryPath = join(STATE_DIR, `refresh.${process.pid}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, JSON.stringify({ requestedAt: Date.now() }), {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    await rename(temporaryPath, REFRESH_REQUEST_PATH);
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => {});
  }
}

export async function consumeUsageRefreshRequest(): Promise<boolean> {
  const claimPath = join(STATE_DIR, `refresh.${process.pid}.${randomUUID()}.claim`);
  try {
    await rename(REFRESH_REQUEST_PATH, claimPath);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    return false;
  }

  try {
    const request = JSON.parse(await readFile(claimPath, "utf8")) as { requestedAt?: unknown };
    return typeof request.requestedAt === "number" && Number.isFinite(request.requestedAt) &&
      Date.now() - request.requestedAt <= REFRESH_REQUEST_MAX_AGE_MS;
  } catch {
    return false;
  } finally {
    await rm(claimPath, { force: true }).catch(() => {});
  }
}

export async function fetchCopilotUsage(token: string): Promise<CopilotUsage | null> {
  try {
    const response = await fetch("https://api.github.com/copilot_internal/user", {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`[copilot-usage] GitHub Copilot usage request failed (HTTP ${response.status})`);
      return null;
    }

    const data = (await response.json()) as CopilotUserResponse;
    const premium = data.quota_snapshots?.premium_interactions;
    if (!premium || premium.unlimited) return null;
    if (!Number.isFinite(premium.entitlement) || !Number.isFinite(premium.remaining) || premium.entitlement <= 0) {
      return null;
    }

    const used = Math.max(0, premium.entitlement - premium.remaining);
    return {
      used,
      quota: premium.entitlement,
      remaining: premium.remaining,
      percentage: (used / premium.entitlement) * 100,
    };
  } catch {
    console.error("[copilot-usage] GitHub Copilot usage request failed");
    return null;
  }
}

export function progressBar(used: number, total: number, width = 20): string {
  const percentage = Math.max(0, Math.min(100, Math.round((used / total) * 100)));
  const filled = Math.round((percentage / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

export function displayNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function formatUsage(usage: CopilotUsage): string {
  const { used, quota, remaining, percentage } = usage;
  return `${progressBar(used, quota)} ${displayNumber(percentage)}%\n${displayNumber(used)}/${quota} • ${displayNumber(remaining)} left`;
}

const TUI_DIR = join(STATE_DIR, "tui-sessions");
const TUI_TTL_MS = 30_000;

const markerPath = (sessionID: string) => join(TUI_DIR, sessionID.replace(/[^A-Za-z0-9_-]/g, "_"));

export async function markTuiSession(sessionID: string): Promise<void> {
  try {
    await mkdir(TUI_DIR, { recursive: true });
    await writeFile(markerPath(sessionID), String(Date.now()));
  } catch {
    // best effort
  }
}

export async function isTuiSession(sessionID: string): Promise<boolean> {
  try {
    const info = await stat(markerPath(sessionID));
    return Date.now() - info.mtimeMs < TUI_TTL_MS;
  } catch {
    return false;
  }
}

export function formatUsageLine(usage: CopilotUsage): string {
  return `Copilot ${displayNumber(usage.percentage)}% • ${displayNumber(usage.used)}/${usage.quota} • ${displayNumber(usage.remaining)} left`;
}

const STALE_MARKER_MS = 24 * 60 * 60 * 1000;

export async function cleanupStaleMarkers(): Promise<void> {
  try {
    for (const name of await readdir(TUI_DIR)) {
      const file = join(TUI_DIR, name);
      const info = await stat(file);
      if (Date.now() - info.mtimeMs > STALE_MARKER_MS) await rm(file, { force: true });
    }
  } catch {
    // best effort
  }
}
