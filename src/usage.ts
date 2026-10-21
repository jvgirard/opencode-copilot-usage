import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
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

interface OpenCodeAuth {
  "github-copilot"?: {
    refresh?: string;
  };
}

export interface CopilotUsage {
  used: number;
  quota: number;
  remaining: number;
  percentage: number;
}

const FETCH_TIMEOUT_MS = 10_000;

export async function getRefreshToken(): Promise<string | null> {
  try {
    const authPath = join(homedir(), ".local", "share", "opencode", "auth.json");
    const auth = JSON.parse(await readFile(authPath, "utf8")) as OpenCodeAuth;
    return auth["github-copilot"]?.refresh ?? null;
  } catch {
    return null;
  }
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

const TUI_DIR = join(homedir(), ".local", "state", "opencode-copilot-usage", "tui-sessions");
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
