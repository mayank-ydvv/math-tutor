import { randomUUID } from "node:crypto";
import { expect, test, type Route } from "@playwright/test";

const API = "http://localhost:8000";
const CORS = {
  "access-control-allow-origin": "http://localhost:3000",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type",
};
const QUESTION = "how do I start problem 1";
const HINT = "Start by recalling what it means for a signal to be right-sided.";

function sse(events: unknown[]): string {
  return events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
}

async function preflight(route: Route): Promise<boolean> {
  if (route.request().method() !== "OPTIONS") return false;
  await route.fulfill({ status: 204, headers: CORS });
  return true;
}

test("hold the mic, ask, hear a hint and see the line lit", async ({ page }) => {
  const asked: Array<{ transcript: string; snapshot: string; lines: unknown[] }> = [];
  let audioBytes = 0;

  // ---- mocked API ----
  await page.route(`${API}/health`, (r) => r.fulfill({ json: { ok: true }, headers: CORS }));
  await page.route(`${API}/check`, async (r) => {
    if (await preflight(r)) return;
    await r.fulfill({ json: { lines: [], mistakes: [] }, headers: CORS });
  });
  await page.route(`${API}/ask`, async (r) => {
    if (await preflight(r)) return;
    asked.push(JSON.parse(r.request().postData() ?? "{}"));
    await r.fulfill({
      status: 200,
      headers: { ...CORS, "content-type": "text/event-stream" },
      body: sse([
        { type: "lines", lines: [{ id: "L1", latex: "x(t)=e^{-2t}u(t)", bbox: [120, 110, 560, 150] }] },
        { tool: "highlight", lineId: "L1" },
        { tool: "speak", text: HINT },
        { type: "done" },
      ]),
    });
  });
  await page.routeWebSocket(/\/audio\?/, (ws) => {
    ws.onMessage((msg) => {
      if (typeof msg !== "string") {
        audioBytes += msg.length;
        return;
      }
      if (JSON.parse(msg).type === "speech_end") {
        ws.send(JSON.stringify({ type: "final", text: QUESTION }));
        ws.send(JSON.stringify({ type: "gate", ask: true }));
      }
    });
  });

  // ---- a fresh notebook ----
  await page.goto(`/session/${randomUUID()}`);
  const mic = page.getByRole("button", { name: "Hold to ask" });
  await expect(mic).toBeVisible();
  await expect(page.locator(".tl-image").first()).toBeVisible(); // the starter page

  // ---- hold to talk ----
  const box = await mic.boundingBox();
  if (!box) throw new Error("mic button has no box");
  const hold = async (ms: number) => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(page.locator(".voice")).toHaveAttribute("data-status", "listening");
    await page.waitForTimeout(ms); // the fake mic plays a tone meanwhile
    await page.mouse.up();
  };
  await hold(1200);

  // ---- the answer lands in the panel and on the page ----
  await expect(page.locator('.conversation li[data-role="student"]')).toContainText(QUESTION);
  await expect(page.locator('.conversation li[data-role="tutor"]')).toContainText(HINT);
  await expect(page.locator(".tutor-highlight")).toBeVisible();

  // ---- and the client sent what the contract says ----
  expect(audioBytes).toBeGreaterThan(0.5 * 32_000); // first press also opens the mic: ≥ 0.5 s of 1.2 s
  expect(asked).toHaveLength(1);
  expect(asked[0]!.transcript).toBe(QUESTION);
  expect(asked[0]!.snapshot.length).toBeGreaterThan(1000); // a WebP of the page

  // ---- second question: the mic is already open, so the whole hold is captured ----
  audioBytes = 0;
  await hold(1000);
  await expect.poll(() => asked.length).toBe(2);
  expect(audioBytes).toBeGreaterThan(0.8 * 32_000); // ≥ 0.8 s of a 1 s hold (16 kHz, 16-bit)
});
