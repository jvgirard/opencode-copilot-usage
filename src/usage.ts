import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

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

export type UsageSnapshot =
  | { state: "loading"; updatedAt: number }
  | { state: "missing-auth"; updatedAt: number }
  | { state: "unavailable"; updatedAt: number }
  | { state: "ready"; updatedAt: number; usage: CopilotUsage };

const FETCH_TIMEOUT_MS = 10_000;
const STATE_DIR = join(homedir(), ".local", "state", "opencode-copilot-usage");
const SNAPSHOT_PATH = join(STATE_DIR, "usage.json");

export async function writeUsageSnapshot(snapshot: UsageSnapshot): Promise<void> {
  try {
    await mkdir(STATE_DIR, { recursive: true, mode: 0o700 });
    await chmod(STATE_DIR, 0o700);
    await writeFile(SNAPSHOT_PATH, JSON.stringify(snapshot), { encoding: "utf8", mode: 0o600 });
    await chmod(SNAPSHOT_PATH, 0o600);
  } catch (error) {
    console.error("[copilot-usage] Failed to save usage snapshot:", error);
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
  try {
    const snapshot = JSON.parse(await readFile(SNAPSHOT_PATH, "utf8")) as Record<string, unknown>;
    if (typeof snapshot.updatedAt !== "number" || !Number.isFinite(snapshot.updatedAt)) return null;
    if (snapshot.state === "loading" || snapshot.state === "missing-auth" || snapshot.state === "unavailable") {
      return { state: snapshot.state, updatedAt: snapshot.updatedAt };
    }
    if (snapshot.state === "ready" && isCopilotUsage(snapshot.usage)) {
      return { state: "ready", updatedAt: snapshot.updatedAt, usage: snapshot.usage };
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchCopilotUsage(token: string): Promise<CopilotUsage | null> {
  try {
    const response = await fetch("https://api.github.com/copilot_internal/user", {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return null;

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
  } catch (error) {
    console.error("[copilot-usage] Failed to fetch usage:", error);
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
