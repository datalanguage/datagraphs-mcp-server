import { describe, expect, it } from "vitest";
import { generateInstructions } from "./instructions.js";

describe("server instructions", () => {
  it("point the model at get_relevant_documents when the schema was discovered", () => {
    const instructions = generateInstructions({
      model: { name: "Energy", classes: [] },
      datasets: { results: [], search: { totalConcepts: 0 } },
    });

    expect(instructions).toContain("get_relevant_documents");
  });

  it("point the model at get_relevant_documents when discovery found nothing", () => {
    const instructions = generateInstructions({ model: null, datasets: null });

    expect(instructions).toContain("get_relevant_documents");
  });
});
