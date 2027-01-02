import { expect, test, type Page } from "@playwright/test";

// Email and password sign-in on the mock build: the mock refuses the password "wrong-password".

async function openLogin(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Sign in to existing account" }).click();
  await expect(page.getByText("Sign in to Hungry", { exact: true })).toBeVisible();
}

test("Login asks for an email and a password, and never offers an emailed code", async ({
  page,
}) => {
  await openLogin(page);
  await expect(page.getByText(/Email me a code|Use a password instead/)).toHaveCount(0);
  await page.getByLabel("Email address", { exact: true }).fill("qa@hungry.test");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText(/^(You are at|Picks across|Showing food in)/).first()).toBeVisible({
    timeout: 30_000,
  });
});

test("a wrong password marks the field, and Forgot password has the address filled in", async ({
  page,
}) => {
  await openLogin(page);
  await page.getByLabel("Email address", { exact: true }).fill("qa-code@hungry.test");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByText("Forgot password", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByLabel("Email address", { exact: true }).filter({ visible: true }),
  ).toHaveValue("qa-code@hungry.test");
});

test("a mistyped provider domain offers the likely address", async ({ page }) => {
  await openLogin(page);
  await page.getByLabel("Email address", { exact: true }).fill("qa@gmial.com");
  await page.getByLabel("Email address", { exact: true }).blur();
  await page.getByRole("button", { name: "Use this address: qa@gmail.com" }).click();
  await expect(page.getByLabel("Email address", { exact: true })).toHaveValue("qa@gmail.com");
});

test("the web address never carries the email a screen was opened with", async ({ page }) => {
  await openLogin(page);
  await page.getByLabel("Email address", { exact: true }).fill("qa-link@hungry.test");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByText("Forgot password", { exact: true }).first()).toBeVisible();
  expect(page.url()).not.toContain("email");
  expect(page.url()).not.toContain("qa-link");
});

test.describe("a 320x568 phone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("Create account fits its form and button within one scroll", async ({ page }) => {
    await openLogin(page);
    await page.getByRole("button", { name: "Create account" }).click();
    const name = page.getByLabel("Name shown on your reviews").filter({ visible: true });
    await expect(name).toBeVisible();
    await expect(
      page.getByLabel("Create password", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    const submit = page
      .getByRole("button", { name: "Create account", exact: true })
      .filter({ visible: true });
    const box = await submit.boundingBox();
    const nameBox = await name.boundingBox();
    // From the name field to the button is less than one 568 px screen.
    expect(box && nameBox && box.y + box.height - nameBox.y).toBeLessThan(568);
    await submit.scrollIntoViewIfNeeded();
    await expect(submit).toBeInViewport();
  });
});
