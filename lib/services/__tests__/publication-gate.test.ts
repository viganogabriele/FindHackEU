import { describe, expect, it } from "vitest";
import { initialModerationState } from "@/lib/services/publication-gate";

describe("initialModerationState", () => {
  it("holds back an in-person event whose country is unknown", () => {
    expect(
      initialModerationState({ source: "devpost", location_type: "physical" }),
    ).toBe("pending");
  });

  it.each([
    { source: "devpost", location_type: "physical", country_code: "DE" },
    { source: "devpost", location_type: "online" },
    { source: "devpost", location_type: "tbd" },
    // Luma is only searched inside Europe.
    { source: "luma", location_type: "physical" },
  ] as const)("publishes %o", (event) => {
    expect(initialModerationState(event)).toBe("approved");
  });
});
