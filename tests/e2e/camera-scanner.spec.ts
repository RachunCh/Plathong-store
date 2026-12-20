import { expect, test, type Page } from "@playwright/test";
import { ean13Modules } from "../support/ean13";
import { addProduct, loginAs, reset } from "./helpers";

test.beforeEach(async () => {
  await reset();
});

const MILK = "4901234567894";
const TEA = "4902102072670";
const UNKNOWN = "4900000000009";

type Camera = "works" | "denied" | "nocamera" | "unsupported" | "insecure";

// Replaces the camera with a canvas that draws whichever barcode the test sets in window.__code (nothing when
// it is empty), so the whole scanner runs: the stream, the frame reading and the lookup. The torch is a stub.
async function stubCamera(page: Page, mode: Camera) {
  const modules = Object.fromEntries([MILK, TEA, UNKNOWN].map((code) => [code, ean13Modules(code)]));
  await page.addInitScript(
    ({ mode, modules }) => {
      const w = window as unknown as { __code: string; __torch: boolean | null };
      w.__code = "";
      w.__torch = null;
      if (mode === "insecure") Object.defineProperty(window, "isSecureContext", { value: false });
      if (mode === "unsupported") Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
      if (mode === "denied" || mode === "nocamera") {
        const name = mode === "denied" ? "NotAllowedError" : "NotFoundError";
        Object.defineProperty(navigator, "mediaDevices", {
          value: { getUserMedia: () => Promise.reject(Object.assign(new Error(name), { name })) },
          configurable: true,
        });
      }
      if (mode !== "works") return;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            const canvas = document.createElement("canvas");
            canvas.width = 640;
            canvas.height = 480;
            const context = canvas.getContext("2d")!;
            const draw = () => {
              context.fillStyle = "#fff";
              context.fillRect(0, 0, 640, 480);
              const bars = (modules as Record<string, string>)[w.__code];
              if (!bars) return;
              context.fillStyle = "#000";
              const unit = 4;
              const left = (640 - bars.length * unit) / 2;
              for (let index = 0; index < bars.length; index++) if (bars[index] === "1") context.fillRect(left + index * unit, 140, unit, 200);
            };
            draw();
            setInterval(draw, 80);
            const stream = canvas.captureStream(15);
            const track = stream.getVideoTracks()[0];
            (track as unknown as { getCapabilities: () => object }).getCapabilities = () => ({ torch: true });
            track.applyConstraints = async (constraints) => {
              w.__torch = (constraints?.advanced?.[0] as { torch?: boolean } | undefined)?.torch ?? null;
            };
            return stream;
          },
        },
      });
    },
    { mode, modules },
  );
}

const show = (page: Page, code: string) => page.evaluate((value) => ((window as unknown as { __code: string }).__code = value), code);
const dialog = (page: Page) => page.getByTestId("scanner-dialog");
const status = (page: Page) => page.getByTestId("scanner-status");
const openScanner = async (page: Page) => {
  await page.getByRole("button", { name: /\(Scan with camera\)/ }).click();
  await expect(dialog(page)).toBeVisible();
};

const posSearch = (page: Page) => page.getByRole("combobox", { name: /Scan or search a product/ });
const cartLine = (page: Page, sku: string) => page.locator(`[data-testid=cart-line][data-sku="${sku}"]`);
const quantityOf = (page: Page, sku: string) => cartLine(page, sku).getByLabel(new RegExp(`Quantity\\) ${sku}$`));

async function seed() {
  await addProduct({ sku: "MILK", nameTh: "นมสด", nameJa: "牛乳", barcode: MILK, stock: 20 });
  await addProduct({ sku: "TEA", nameTh: "ชาเขียว", nameJa: "緑茶", barcode: TEA, stock: 20 });
}

test.describe("camera scanner at the register", () => {
  test("a scanned barcode is added once even while it stays in view, again after it left, and other codes add their own @mobile", async ({ page }) => {
    await seed();
    await stubCamera(page, "works");
    await loginAs(page, "staff");
    await page.goto("/pos");
    await openScanner(page);

    await show(page, MILK);
    await expect(status(page)).toContainText(`Scanned) ${MILK}`);
    await expect(dialog(page).getByTestId("scanner-guide")).toBeVisible();
    // The window stays open for the next scan; the cart behind it has the product.
    await expect(quantityOf(page, "MILK")).toHaveValue("1");

    // Held in front of the camera for longer than the 1.2 s window: still one.
    await page.waitForTimeout(2000);
    await expect(quantityOf(page, "MILK")).toHaveValue("1");

    // Taken away and shown again: a new scan.
    await show(page, "");
    await page.waitForTimeout(1600);
    await show(page, MILK);
    await expect(quantityOf(page, "MILK")).toHaveValue("2");

    await show(page, TEA);
    await expect(cartLine(page, "TEA")).toBeVisible();
    await expect(quantityOf(page, "TEA")).toHaveValue("1");
    await expect(quantityOf(page, "MILK")).toHaveValue("2");

    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("an unknown code says so, and comes back in the search box", async ({ page }) => {
    await seed();
    await stubCamera(page, "works");
    await loginAs(page, "staff");
    await page.goto("/pos");
    await openScanner(page);

    await show(page, UNKNOWN);
    await expect(status(page)).toContainText("Not found");
    await expect(page.getByTestId("cart-line")).toHaveCount(0);
    await dialog(page).getByRole("button", { name: /\(Close\)/ }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(posSearch(page)).toHaveValue(UNKNOWN);
  });

  test("the flash switch shows when the camera has one and turns it on and off", async ({ page }) => {
    await stubCamera(page, "works");
    await loginAs(page, "staff");
    await page.goto("/pos");
    await openScanner(page);

    const torch = (on: boolean) => page.evaluate(() => (window as unknown as { __torch: boolean | null }).__torch).then((value) => value === on);
    await dialog(page).getByRole("button", { name: /\(Flash on\)/ }).click();
    await expect.poll(() => torch(true)).toBe(true);
    await dialog(page).getByRole("button", { name: /\(Flash off\)/ }).click();
    await expect.poll(() => torch(false)).toBe(true);
  });

  for (const [mode, expected] of [
    ["denied", "Camera permission was denied"],
    ["nocamera", "No camera was found"],
    ["unsupported", "This browser can't use the camera"],
    ["insecure", "only works on a secure https:// page"],
  ] as const) {
    test(`without a usable camera (${mode}) it explains why, and typing the barcode still adds the product`, async ({ page }) => {
      await seed();
      await stubCamera(page, mode);
      await loginAs(page, "staff");
      await page.goto("/pos");
      await openScanner(page);

      await expect(page.getByTestId("scanner-problem")).toHaveAttribute("data-problem", mode);
      await expect(page.getByTestId("scanner-problem")).toContainText(expected);
      await expect(dialog(page).locator("video")).toHaveCount(0);

      await dialog(page).getByLabel(/Or type the barcode/).fill(MILK);
      await dialog(page).getByRole("button", { name: /\(Search\)/ }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(quantityOf(page, "MILK")).toHaveValue("1");
    });
  }
});

test.describe("camera scanner when receiving stock", () => {
  test("a scanned product is listed once; scanning it again says it is already there", async ({ page }) => {
    await seed();
    await stubCamera(page, "works");
    await loginAs(page, "admin");
    await page.goto("/stock/receive");
    await openScanner(page);

    await show(page, MILK);
    await expect(status(page)).toContainText(`Scanned) ${MILK}`);
    await expect(page.getByTestId("receive-count")).toContainText("1 / 500");

    await show(page, "");
    await page.waitForTimeout(1600);
    await show(page, MILK);
    await expect(page.getByRole("status").filter({ hasText: "is already in the list" })).toBeAttached();
    await expect(page.getByTestId("receive-count")).toContainText("1 / 500");
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  });
});
