import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import Database from "better-sqlite3";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) => { const project = process.env.M3_WEBKIT === "true" ? "webkit-390" : "mobile-390"; test.skip(testInfo.project.name !== project, "M3 stateful acceptance runs once per isolated database."); });

test("bootstrap, authentication, household isolation, invitations, and permissions", async ({ page, request }) => {
  await mkdir("artifacts/m3-review", { recursive: true });
  expect((await request.get("/api/app/context")).status()).toBe(401);
  expect((await request.post("/api/setup", { data: { setupToken: "wrong" }, headers: { origin: "http://127.0.0.1:3100" } })).status()).toBe(403);
  expect((await request.post("/api/setup", { data: { setupToken: "e2e-operator-token" }, headers: { origin: "http://untrusted.example" } })).status()).toBe(403);
  await page.goto("/setup");
  await expect(page.getByRole("heading", { name: "Set up this instance" })).toBeVisible();
  await page.screenshot({ path: "artifacts/m3-review/setup-390.png", fullPage: true });
  await page.getByLabel("Operator setup token").fill("e2e-operator-token");
  await page.getByLabel("Your name").fill("Owner Test");
  await page.getByLabel("Email").fill("owner@example.test");
  await page.getByRole("textbox", { name: "Password" }).fill("owner-password-1234");
  await page.getByLabel("Household name").fill("Test Household");
  const setupResponsePromise = page.waitForResponse((response) => response.url().endsWith("/api/setup") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Create first household" }).click();
  const setupCookieHeader = (await (await setupResponsePromise).allHeaders())["set-cookie"]?.toLowerCase() ?? "";
  expect(setupCookieHeader).toContain("httponly");
  expect(setupCookieHeader).toContain("samesite=lax");
  await expect(page).toHaveURL(new RegExp("/$"));
  await expect(page.getByText("No expenses yet")).toBeVisible();
  await expect(page.getByText(/Prototype financial records are isolated/)).toBeVisible();
  await page.screenshot({ path: "artifacts/m3-review/household-empty-390.png", fullPage: true });

  await page.getByRole("combobox", { name: "Current household" }).click();
  await expect(page.getByRole("option", { name: /Test Household.*owner.*NZD/i })).toBeVisible();
  await expect(page.getByRole("option", { name: "Create household" })).toBeVisible();
  await page.screenshot({ path: "artifacts/m3-review/household-selector-390.png" });
  await page.getByRole("option", { name: "Create household" }).click();
  await expect(page).toHaveURL(/\/households\/new$/);
  await page.screenshot({ path: "artifacts/m3-review/create-household-390.png", fullPage: true });
  await page.getByLabel("Household name").fill("Second Household");
  await page.getByRole("button", { name: "Currency: NZD" }).click();
  await page.getByPlaceholder("Search currency…").fill("AUD");
  await page.getByRole("button", { name: /AUD.*Australian dollar/i }).click();
  await page.getByLabel("Timezone").fill("Australia/Sydney");
  await page.getByRole("button", { name: "Create household" }).click();
  await expect(page).toHaveURL(new RegExp("/$"));
  await expect(page.getByText("Second Household · real household")).toBeVisible();
  await expect(page.getByText("No expenses yet")).toBeVisible();
  await page.screenshot({ path: "artifacts/m3-review/second-household-empty-390.png", fullPage: true });

  await page.getByRole("combobox", { name: "Current household" }).click();
  await expect(page.getByRole("option", { name: /Second Household.*owner.*AUD/i })).toBeVisible();
  await expect(page.getByRole("option", { name: /Test Household.*owner.*NZD/i })).toBeVisible();
  await page.screenshot({ path: "artifacts/m3-review/multi-household-selector-390.png" });
  await page.getByRole("option", { name: /Test Household.*owner.*NZD/i }).click();
  await expect(page.getByText("Test Household · real household")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Current household" })).toContainText("Test Household");

  const forgedSelection = await page.request.post("/api/households/select", { data: { householdId: "forged" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(forgedSelection.status()).toBe(403);
  const forgedOwnerUpdate = await page.request.patch("/api/households", { data: { householdId: "forged", name: "Forged", currency: "NZD", timezone: "Pacific/Auckland" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(forgedOwnerUpdate.status()).toBe(403);
  const missingOrigin = await page.request.post("/api/households/select", { data: { householdId: "forged" } });
  expect(missingOrigin.status()).toBe(403);
  const missingHouseholdId = await page.request.patch("/api/households", { data: { name: "Missing", currency: "NZD", timezone: "Pacific/Auckland" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(missingHouseholdId.status()).toBe(400);
  expect((await page.request.post("/api/households/select", { data: { householdId: "" }, headers: { origin: "http://127.0.0.1:3100" } })).status()).toBe(400);
  const unsupportedCurrency = await page.request.patch("/api/households", { data: { householdId: ownerContextId(await page.request.get("/api/app/context")), name: "Test Household", currency: "ZZZ", timezone: "Pacific/Auckland" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(unsupportedCurrency.status()).toBe(400);
  const invalidTimezone = await page.request.patch("/api/households", { data: { householdId: ownerContextId(await page.request.get("/api/app/context")), name: "Test Household", currency: "NZD", timezone: "Not/A_Zone" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(invalidTimezone.status()).toBe(400);
  const oversizedBody = await page.request.post("/api/households", { data: { name: "x".repeat(17_000), currency: "NZD", timezone: "Pacific/Auckland" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(oversizedBody.status()).toBe(413);
  for (const malformed of ["{", "[]", "null", "true"]) {
    const response = await page.request.fetch("/api/households", { method: "POST", data: malformed, headers: { origin: "http://127.0.0.1:3100", "content-type": "application/json" } });
    expect(response.status()).toBe(400);
  }
  const wrongTypes = await page.request.post("/api/households", { data: { name: ["Not a string"], currency: { code: "NZD" }, timezone: 42 }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(wrongTypes.status()).toBe(400);

  const directSignup = await request.post("/api/auth/sign-up/email", { data: { name: "Bypass", email: "bypass@example.test", password: "bypass-password-1234" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(directSignup.status()).toBe(403);
  for (const path of ["/api/auth/sign-up/email/", "/api/auth/signup/email"]) {
    expect((await request.post(path, { data: { name: "Bypass", email: "bypass@example.test", password: "bypass-password-1234" } })).status()).toBe(403);
  }
  const recoveryStatuses: number[] = [];
  for (let index = 0; index < 4; index += 1) recoveryStatuses.push((await request.post("/api/setup/recover", { data: { setupToken: "e2e-operator-token" }, headers: { origin: "http://127.0.0.1:3100", "x-forwarded-for": `203.0.113.${index + 1}` } })).status());
  expect(recoveryStatuses).toEqual([200, 200, 200, 429]);

  await page.getByRole("link", { name: "Settings", exact: true }).first().click();
  await expect(page.locator("#profile").locator("..").getByLabel("Name")).toHaveValue("Owner Test");
  await page.screenshot({ path: "artifacts/m3-review/settings-profile-390.png", fullPage: true });
  await page.screenshot({ path: "artifacts/m3-review/members-390.png", fullPage: true });
  await page.getByRole("button", { name: "Create invitation" }).click();
  const invitationLink = page.getByRole("alert").getByText(/http:\/\/127\.0\.0\.1:3100\/invite/);
  await expect(invitationLink).toBeVisible();
  const invitationUrl = await invitationLink.textContent();
  expect(invitationUrl).toBeTruthy();
  await invitationLink.evaluate((element) => { element.textContent = "[redacted invitation link]"; });
  await page.screenshot({ path: "artifacts/m3-review/create-invitation-390.png", fullPage: true });

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.screenshot({ path: "artifacts/m3-review/login-390.png", fullPage: true });
  await page.getByLabel("Email").fill("owner@example.test");
  await page.getByRole("textbox", { name: "Password" }).fill("incorrect-password-1234");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await page.screenshot({ path: "artifacts/m3-review/login-validation-failure-390.png", fullPage: true });
  await page.goto(invitationUrl!);
  await expect(page.getByRole("heading", { name: "Household invitation" })).toBeVisible();
  await page.screenshot({ path: "artifacts/m3-review/accept-invitation-390.png", fullPage: true });
  await page.getByLabel("Your name").fill("Member Test");
  await page.getByLabel("Email").fill("member@example.test");
  await page.getByRole("textbox", { name: "Password" }).fill("member-password-1234");
  await page.getByRole("button", { name: "Join Test Household" }).click();
  await expect(page).toHaveURL(new RegExp("/$"));
  await page.reload();
  await expect(page.getByText("No expenses yet")).toBeVisible();

  const joinedContext = (await (await page.request.get("/api/app/context")).json()) as { active: { id: string } };
  const memberInvite = await page.request.post("/api/invitations", { data: { householdId: joinedContext.active.id }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(memberInvite.status()).toBe(403);
  const crossHousehold = await page.request.patch("/api/households", { data: { householdId: "forged", name: "Forged", currency: "NZD", timezone: "Pacific/Auckland" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(crossHousehold.status()).toBe(403);

  await page.getByRole("combobox", { name: "Current household" }).click();
  await expect(page.getByRole("option", { name: /Test Household.*member.*NZD/i })).toBeVisible();
  await page.getByRole("option", { name: "Create household" }).click();
  await page.getByLabel("Household name").fill("Member Home");
  await page.getByRole("button", { name: "Create household" }).click();
  await expect(page.getByText("Member Home · real household")).toBeVisible();
  const ownerContext = await page.request.get("/api/app/context");
  expect(ownerContext.status()).toBe(200);
  const ownerContextBody = await ownerContext.json();
  expect(ownerContextBody.active).toMatchObject({ name: "Member Home", role: "owner", defaultCurrency: "NZD", timezone: "Pacific/Auckland" });
  expect(ownerContextBody.members).toHaveLength(1);
  expect(ownerContextBody.households).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "Test Household", role: "member" }),
    expect.objectContaining({ name: "Member Home", role: "owner" }),
  ]));

  await page.getByRole("combobox", { name: "Current household" }).click();
  await page.getByRole("option", { name: /Test Household.*member.*NZD/i }).click();
  await page.reload();
  const memberContext = await page.request.get("/api/app/context");
  const memberContextBody = await memberContext.json();
  expect(memberContextBody.active).toMatchObject({ name: "Test Household", role: "member", defaultCurrency: "NZD", timezone: "Pacific/Auckland" });
  expect(memberContextBody.members).toHaveLength(2);
  await expect(page.getByText(/Prototype financial records are isolated/)).toBeVisible();

  await page.goto(invitationUrl!);
  await expect(page.getByText("Invitation unavailable")).toBeVisible();

  const sqlite = new Database("data/e2e.db");
  const member = sqlite.prepare("select id from user where email='member@example.test'").get() as { id: string };
  const households = sqlite.prepare("select id,name from household where name in ('Test Household','Member Home')").all() as Array<{ id: string; name: string }>;
  const testHouseholdId = households.find((item) => item.name === "Test Household")!.id;
  const memberHomeId = households.find((item) => item.name === "Member Home")!.id;
  sqlite.prepare("delete from membership where household_id=? and user_id=?").run(testHouseholdId, member.id);
  const revokedHouseholdMutation = await page.request.patch("/api/households", { data: { householdId: testHouseholdId, name: "Denied", currency: "NZD", timezone: "Pacific/Auckland" }, headers: { origin: "http://127.0.0.1:3100" } });
  expect(revokedHouseholdMutation.status()).toBe(403);
  await page.goto("/");
  await expect(page.getByText("Member Home · real household")).toBeVisible();
  sqlite.prepare("delete from membership where household_id=? and user_id=?").run(memberHomeId, member.id);
  sqlite.close();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Account access restricted" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with invitation" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create household" })).toHaveCount(0);
  await page.goto("/households/new");
  await expect(page).toHaveURL(new RegExp("/$"));
  await expect(page.getByRole("heading", { name: "Account access restricted" })).toBeVisible();
  await page.getByLabel("Invitation link").fill(invitationUrl!);
  await page.getByRole("button", { name: "Continue with invitation" }).click();
  await expect(page).toHaveURL(/\/invite\?token=/);
  await expect(page.getByText("Invitation unavailable")).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login/);
  await page.screenshot({ path: "artifacts/m3-review/signed-out-390.png", fullPage: true });
});

async function ownerContextId(response: Awaited<ReturnType<import("@playwright/test").APIRequestContext["get"]>>) {
  return ((await response.json()) as { active: { id: string } }).active.id;
}
