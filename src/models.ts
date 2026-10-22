const COPILOT_PROVIDER_PREFIX = "github-copilot";
const CREDITS_PER_USD = 100;

interface RawCost {
  input?: number;
  output?: number;
  cache?: { read?: number };
}

interface RawModel {
  id?: string;
  modelID?: string;
  providerID?: string;
  name?: string;
  cost?: RawCost | readonly RawCost[];
  variants?: readonly { id?: string }[];
}

export interface ModelCost {
  providerID: string;
  modelID: string;
  name: string;
  input: number;
  output: number;
  cacheRead: number | null;
  variants: string[];
}

const credits = (usdPerMillion: number): number => Math.round(usdPerMillion * CREDITS_PER_USD * 100) / 100;

export function toModelCost(model: RawModel): ModelCost | null {
  if (!model.providerID?.startsWith(COPILOT_PROVIDER_PREFIX)) return null;
  const cost = Array.isArray(model.cost) ? model.cost[0] : (model.cost as RawCost | undefined);
  if (!cost || typeof cost.input !== "number" || typeof cost.output !== "number") return null;
  const modelID = model.modelID ?? model.id ?? "";
  return {
    providerID: model.providerID,
    modelID,
    name: model.name ?? modelID,
    input: credits(cost.input),
    output: credits(cost.output),
    cacheRead: typeof cost.cache?.read === "number" ? credits(cost.cache.read) : null,
    variants: (model.variants ?? []).map((variant) => variant.id).filter((id): id is string => typeof id === "string"),
  };
}

export function copilotModelCosts(models: readonly unknown[]): ModelCost[] {
  return models
    .map((model) => toModelCost(model as RawModel))
    .filter((cost): cost is ModelCost => cost !== null)
    .sort((a, b) => a.output - b.output || a.input - b.input || a.name.localeCompare(b.name));
}

export function formatModelCost(cost: ModelCost): string {
  const cache = cost.cacheRead === null ? "" : ` • cache ${cost.cacheRead}`;
  return `in ${cost.input} • out ${cost.output}${cache}`;
}
