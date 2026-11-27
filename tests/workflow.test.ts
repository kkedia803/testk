import { describe, expect, it } from "vitest";
import { applyAction, newState } from "@/lib/exceptions/workflow";

describe("exception workflow (FR-19)", () => {
  it("resolves, comments, escalates and reopens", () => {
    let s = newState();
    s = applyAction(s, { type: "comment", text: "Called Zomato" }, "Asha");
    s = applyAction(s, { type: "escalate", to: "Founder", note: "needs ticket" }, "Asha");
    expect(s.status).toBe("escalated");
    s = applyAction(s, { type: "status", to: "resolved", note: "refund received" }, "Asha");
    s = applyAction(s, { type: "status", to: "open" }, "Asha");
    expect(s.history.map((h) => h.to)).toEqual(["escalated", "resolved", "open"]);
    expect(s.comments.length).toBeGreaterThanOrEqual(3);
  });
  it("rejects invalid transitions", () => {
    expect(() => applyAction(newState("resolved"), { type: "status", to: "escalated" }, "A")).toThrow();
    expect(() => applyAction(newState(), { type: "comment", text: "  " }, "A")).toThrow();
  });
});
