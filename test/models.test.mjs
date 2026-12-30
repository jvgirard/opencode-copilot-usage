import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { copilotModelCosts, formatModelCost, toModelCost } = await import("../dist/models.js");

const model = (id, cost, extra = {}) => ({ id, providerID: "github-copilot", name: id, cost: [cost], ...extra });

describe("model costs", () => {
  it("converts US$ per million tokens into AI credits", () => {
    const cost = toModelCost(model("a", { input: 2, output: 10, cache: { read: 0.1 } }, { variants: [{ id: "low" }, {}] }));
    assert.deepEqual(
      { input: cost.input, output: cost.output, cacheRead: cost.cacheRead, variants: cost.variants },
      { input: 200, output: 1000, cacheRead: 10, variants: ["low"] },
    );
    assert.equal(formatModelCost(cost), "in 200 • out 1000 • cache 10");
  });

  it("omits the cache price when the model has none", () => {
    assert.equal(formatModelCost(toModelCost(model("a", { input: 1, output: 2 }))), "in 100 • out 200");
  });

  it("keeps only priced Copilot models, cheapest output first", () => {
    const costs = copilotModelCosts([
      model("expensive", { input: 1, output: 30 }),
      model("cheap", { input: 3, output: 5 }),
      { id: "other", providerID: "anthropic", cost: [{ input: 1, output: 1 }] },
      { id: "unpriced", providerID: "github-copilot" },
    ]);
    assert.deepEqual(costs.map((cost) => cost.modelID), ["cheap", "expensive"]);
  });
});
