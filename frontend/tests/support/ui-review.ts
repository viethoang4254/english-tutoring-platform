import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";

export async function captureReview(page: Page, info: TestInfo, name: string, framing: "full" | "viewport" = "full") {
  const directory = process.env.TASK009_UI_IMAGES;
  if (!directory) return;
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Clicks can leave sticky dashboard navigation offset in a full-page capture.
  if (framing === "full") {
    await page.evaluate(() => window.scrollTo({top: 0, left: 0, behavior: "instant"}));
    await page.waitForFunction(() => window.scrollY === 0 && window.scrollX === 0);
  }
  await page.screenshot({
    path: join(directory, name + "-" + info.project.name + ".png"),
    fullPage: framing === "full", animations: "disabled",
    // Hide only the idle Next.js development badge for this capture. Error overlays stay visible.
    style: '[data-next-badge][data-error="false"] { visibility: hidden !important; }',
  });
}
