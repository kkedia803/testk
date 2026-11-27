import { describe, expect, it } from "vitest";
import { REGISTRY } from "@/lib/engine/rules/registry";

describe("finance rule registry (FR-13)", () => {
  for (const rule of REGISTRY) {
    describe(`${rule.id} ${rule.name}`, () => {
      it("has at least one positive and one negative example (meta rule exempt)", () => {
        expect(rule.examples.some((e) => e.expectHits > 0) || rule.id === "R-T01").toBe(true);
        expect(rule.examples.some((e) => e.expectHits === 0)).toBe(true);
      });
      for (const ex of rule.examples) {
        it(ex.name, () => expect(rule.check(ex.build()).length).toBe(ex.expectHits));
      }
    });
  }
});
