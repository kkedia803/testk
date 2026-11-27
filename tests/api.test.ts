import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POST as ingest } from "@/app/api/ingest/route";
import { POST as reconcile } from "@/app/api/reconcile/route";
import { POST as action } from "@/app/api/exceptions/action/route";
import { POST as exportCsv } from "@/app/api/exceptions/export/route";
import { GET as config } from "@/app/api/config/route";
import { GET as rules } from "@/app/api/rules/route";
import manifest from "@/lib/config/manifest.json";

const DIR = path.resolve(__dirname, "../public/samples");
const upload = (name: string, bytes?: Buffer, fileName?: string) => {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array(bytes ?? fs.readFileSync(path.join(DIR, name)))], fileName ?? path.basename(name)));
  fd.set("fileId", `t_${name}`);
  return new Request("http://localhost/api/ingest", { method: "POST", body: fd });
};

describe("API routes", () => {
  it("ingests a sample and returns the envelope", async () => {
    const res = await ingest(upload("swiggy_payout_indiranagar_oct2026.xlsx"));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.ok).toBe(true);
    expect(j.data.file.kind).toBe("swiggy_payout");
  });
  it("returns 415 / 413 / 422 for bad uploads", async () => {
    expect((await ingest(upload("invalid/meeting_notes.txt"))).status).toBe(415);
    expect((await ingest(upload("big.csv", Buffer.alloc(5 * 1024 * 1024), "big.csv"))).status).toBe(413);
    const bad = await ingest(upload("invalid/corrupted_statement.xlsx"));
    expect(bad.status).toBe(422);
    expect((await bad.json()).error.code).toBe("UNREADABLE");
  });
  it("reconciles the golden datasets end to end through the API", async () => {
    const datasets = [];
    for (const f of manifest.files.filter((x) => x.autoLoad)) datasets.push((await (await ingest(upload(f.name))).json()).data.dataset);
    const res = await reconcile(new Request("http://localhost/api/reconcile", { method: "POST", body: JSON.stringify({ datasets }) }));
    const j = await res.json();
    expect(j.ok).toBe(true);
    expect(j.data.exceptions).toHaveLength(manifest.expectedExceptions.length);
    const csv = await exportCsv(new Request("http://localhost/api/exceptions/export", { method: "POST", body: JSON.stringify({ exceptions: j.data.exceptions, states: {} }) }));
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect((await csv.text()).split("\n")[0]).toContain("recommended_action");
  });
  it("rejects malformed reconcile requests and invalid transitions", async () => {
    expect((await reconcile(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ datasets: [{ kind: "nope" }] }) }))).status).toBe(400);
    const bad = await action(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ currentState: { status: "resolved", comments: [], history: [] }, action: { type: "status", to: "escalated" }, actor: "A" }) }));
    expect(bad.status).toBe(400);
  });
  it("serves config and rules without leaking a key", async () => {
    const c = await (await config()).json();
    expect(c.data.aiAvailable).toBe(false);
    expect(JSON.stringify(c)).not.toMatch(/sk-/);
    const r = await (await rules()).json();
    expect(r.data.rules.length).toBeGreaterThan(20);
  });
});
