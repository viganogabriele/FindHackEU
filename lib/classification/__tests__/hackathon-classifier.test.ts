import { describe, expect, it } from "vitest";
import { classifyHackathon } from "@/lib/classification/hackathon-classifier";

// Real titles from Luma and Eventbrite (December 2026).
describe("classifyHackathon", () => {
  it.each([
    "Hackathon CentraleSupélec Metz",
    "BeyondCode Hackaton",
    "Münster.AI Science Ideathon & Get-Together",
    "Hack the Gap",
    "ExeHacks",
    "BloomHack 2027",
    "Campaign Lab Winter Hack Night!",
    "Concours de programmation pour développeurs",
  ])("accepts %s", (title) => {
    expect(classifyHackathon(title).isHackathon).toBe(true);
  });

  it.each([
    // Shortcuts and tricks, not events where something is built.
    "Growth Hack Series Warsaw: The Future of Customer Engagement",
    "Hack Your Career: Networking Breakfast",
    // An audience, not a format.
    "Hacker Room Demo Day",
    // Side events of a hackathon.
    "[MENTORS/JURY] Hackathon CentraleSupélec Paris-Saclay/Rennes/Metz",
    "Accessibility and AI  Hackathon  - Opening Event",
    "Creators’ Barbecue at the Big Screen Hack House, Cannes",
    "ART HACK - the after party",
    // Product demos and talks that merely mention AI and building.
    "From Prototype to Product: Watch AI Agents Build an App, Live, by Voice",
    "Building Your Team’s AI Tool Stack: What to Use, When and Why",
  ])("rejects %s", (title) => {
    expect(classifyHackathon(title).isHackathon).toBe(false);
  });
});
