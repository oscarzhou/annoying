import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import Database from "better-sqlite3";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, testInfo) => { const project = process.env.M3_WEBKIT === "true" ? "webkit-390" : "mobile-390"; test.skip(testInfo.project.name !== project, "M3 stateful acceptance runs once per isolated database."); });

test("bootstrap, authentication, household isolation, invitations, and permissions", async ({ page, request }) => {
  test.setTimeout(120_000);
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

test("real capture, approvals, notifications, currency, and household isolation", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await mkdir("artifacts/m43-review", { recursive: true });
  await mkdir("artifacts/m43-closeout", { recursive: true });
  const origin = { origin: "http://127.0.0.1:3100" };
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@example.test");
  await page.getByRole("textbox", { name: "Password" }).fill("owner-password-1234");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("No expenses yet")).toBeVisible();
  await page.getByRole("combobox", { name: "Current household" }).click();
  await page.getByRole("option", { name: "Create household" }).click();
  await page.getByLabel("Household name").fill("Ledger House");
  await page.getByRole("button", { name: "Create household" }).click();
  await expect(page.getByText(/Ledger House · real household/)).toBeVisible();

  await page.getByRole("link", { name: "Settings", exact: true }).first().click();
  await page.getByRole("button", { name: /Today, only if no affected expense exists/ }).click();
  await page.getByRole("button", { name: "Schedule currency change" }).click();
  await expect(page.getByText(/Effective today/)).toContainText("AUD");
  await page.screenshot({ path: "artifacts/m43-review/currency-settings-390.png", fullPage: true });
  await page.screenshot({ path: "artifacts/m43-closeout/settings-390.png", fullPage: true });

  await page.getByRole("link", { name: "Capture expense" }).first().click();
  await expect(page.getByRole("heading", { name: "New expense" })).toBeVisible();
  await expect(page.getByText("AUD", { exact: true }).first()).toBeVisible();
  const today = await page.locator("#capture-date").inputValue();
  const yesterday = previousDate(today);
  await page.getByLabel("Amount", { exact: true }).fill("12.50");
  await page.locator("#capture-description").fill("Yesterday ferry");
  await page.locator("#capture-date").fill(yesterday);
  await expect(page.getByRole("heading", { name: "Confirm amount and currency" })).toBeVisible();
  await page.getByRole("button", { name: "Use NZD" }).click();
  await page.screenshot({ path: "artifacts/m43-review/capture-390.png", fullPage: true });
  await page.screenshot({ path: "artifacts/m43-closeout/capture-390.png", fullPage: true });
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await page.getByRole("button", { name: "All time" }).click();
  await expect(page.getByRole("link", { name: /Yesterday ferry/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: /Yesterday ferry/ })).toBeVisible();
  await expect(page.getByText("Total spending").first()).toBeVisible();
  await page.screenshot({ path: "artifacts/m43-review/activity-390.png", fullPage: true });
  await page.screenshot({ path: "artifacts/m43-closeout/activity-390.png", fullPage: true });

  await page.getByRole("link", { name: "Capture expense" }).first().click();
  let posts = 0;
  await page.route("**/api/expenses", async (route) => {
    if (route.request().method() === "POST") { posts += 1; await new Promise((resolve) => setTimeout(resolve, 400)); }
    await route.continue();
  });
  await page.getByLabel("Amount", { exact: true }).fill("5.00");
  await page.locator("#capture-description").fill("Coffee");
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.getByRole("button", { name: /Saving|Save expense/ }).click({ force: true }).catch(() => undefined);
  await expect(page).toHaveURL(/\/activity$/);
  expect(posts).toBe(1);
  await page.unroute("**/api/expenses");

  await page.getByRole("link", { name: "Capture expense" }).first().click();
  await page.route("**/api/expenses", (route) => route.abort());
  await page.getByLabel("Amount", { exact: true }).fill("8.00");
  await page.locator("#capture-description").fill("Draft survives");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText(/could not be reached|draft is still here/i).first()).toBeVisible();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("8.00");
  await page.unroute("**/api/expenses");
  await page.getByRole("button", { name: "Cancel expense" }).click();

  await page.goto("/capture");
  await page.getByLabel("Amount", { exact: true }).fill("19.50");
  await page.locator("#capture-description").fill("Books");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByRole("button", { name: "Add foreign details" }).click();
  await page.getByLabel("Foreign amount").fill("10");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await page.getByRole("link", { name: /Books/ }).click();
  await expect(page.getByText(/Foreign purchase/)).toBeVisible();
  await page.screenshot({ path: "artifacts/m43-review/detail-390.png", fullPage: true });
  await page.screenshot({ path: "artifacts/m43-closeout/history-390.png", fullPage: true });

  await page.goto("/settings/categories");
  await expect(page.getByRole("listitem").filter({ hasText: "Groceries" })).toBeVisible();
  await page.getByLabel("New category").fill("Picnic");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Picnic" }).first()).toBeVisible();
  await page.getByLabel("Category to rename").selectOption({ label: "Picnic" });
  await page.getByLabel("Rename category").fill("Picnic basket");
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Picnic basket" })).toBeVisible();
  await page.getByLabel("New tag").fill("Hamper");
  await page.getByRole("button", { name: "Add tag" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Hamper" }).first()).toBeVisible();
  await page.screenshot({ path: "artifacts/m43-closeout/categories-390.png", fullPage: true });
  await page.goto("/capture");
  await page.getByLabel("Amount", { exact: true }).fill("2.00");
  await page.locator("#capture-description").fill("Basket");
  await page.locator("#capture-category").selectOption({ label: "Picnic basket" });
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByRole("button", { name: "Hamper", exact: true }).click();
  await expect(page.getByRole("button", { name: "Hamper", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await page.goto("/settings");
  const alexUrl = await createInvite(page);
  const caseyUrl = await createInvite(page);

  const alex = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const alexPage = await alex.newPage();
  await joinHousehold(alexPage, alexUrl, "Alex Ledger", "alex@example.test", "alex-password-1234");
  const casey = await browser.newContext();
  const caseyPage = await casey.newPage();
  await joinHousehold(caseyPage, caseyUrl, "Casey Ledger", "casey@example.test", "casey-password-1234");

  await page.goto("/capture");
  await page.getByLabel("Amount", { exact: true }).fill("40.00");
  await page.locator("#capture-description").fill("Shared dinner");
  await page.getByRole("button", { name: "Alex Ledger" }).click();
  await page.getByRole("button", { name: "Casey Ledger" }).click();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(page.getByText("Shared dinner").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Shared dinner/ })).toHaveCount(0);

  await alexPage.goto("/");
  await alexPage.getByRole("combobox", { name: "Current household" }).click();
  await alexPage.getByRole("option", { name: /Ledger House/ }).click();
  await expect(alexPage.getByRole("link", { name: /Needs your attention/ })).toBeVisible();
  const unread = alexPage.getByRole("link", { name: /Notifications, [1-9]/ });
  await expect(unread).toBeVisible();
  await alexPage.screenshot({ path: "artifacts/m43-review/home-attention-390.png", fullPage: true });
  const alexContext = (await (await alexPage.request.get("/api/app/context")).json()) as { active: { id: string } };
  const unreadBefore = ((await (await alexPage.request.get(`/api/notifications?householdId=${alexContext.active.id}`)).json()) as { unreadCount: number }).unreadCount;
  expect(unreadBefore).toBeGreaterThan(0);
  await alexPage.getByRole("link", { name: /Notifications/ }).first().click();
  await alexPage.getByRole("button", { name: /Approval requested/ }).first().click();
  await expect(alexPage.getByRole("heading", { name: "Approvals" })).toBeVisible();
  await expect(alexPage.getByRole("button", { name: "Approve" }).first()).toBeVisible();
  const unreadAfter = ((await (await alexPage.request.get(`/api/notifications?householdId=${alexContext.active.id}`)).json()) as { unreadCount: number }).unreadCount;
  expect(unreadAfter).toBeLessThan(unreadBefore);
  await alexPage.screenshot({ path: "artifacts/m43-review/approvals-390.png", fullPage: true });
  await alexPage.screenshot({ path: "artifacts/m43-closeout/approvals-390.png", fullPage: true });
  await alexPage.getByRole("button", { name: "Approve" }).first().click();
  await expect(alexPage.getByText("Nothing in this view")).toBeVisible();
  await caseyPage.goto("/approvals");
  await caseyPage.getByRole("button", { name: "Approve" }).first().click();
  await expect(caseyPage.getByText("Nothing in this view")).toBeVisible();
  await page.goto("/activity");
  await expect(page.getByRole("link", { name: /Shared dinner/ })).toBeVisible();

  await page.goto("/capture");
  await page.getByLabel("Amount", { exact: true }).fill("15.00");
  await page.locator("#capture-description").fill("Taxi");
  await page.getByRole("button", { name: "Alex Ledger" }).click();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await alexPage.goto("/approvals");
  await alexPage.getByRole("button", { name: "Reject" }).click();
  await alexPage.getByLabel("Rejection comment").fill("Not this one");
  await alexPage.getByRole("button", { name: "Reject" }).click();
  await expect(alexPage.getByText("Nothing in this view")).toBeVisible();
  await alexPage.getByRole("button", { name: "Resolved history" }).click();
  await alexPage.getByRole("article", { name: /Taxi/ }).getByRole("button", { name: "Details" }).click();
  await expect(alexPage.getByText("Not this one")).toBeVisible();
  await page.goto("/notifications");
  await expect(page.getByRole("button", { name: /Request rejected/ }).first()).toBeVisible();
  await page.goto("/activity");
  await expect(page.getByRole("link", { name: /Taxi/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Taxi/ })).toHaveCount(0);

  await page.goto("/capture");
  await page.getByLabel("Amount", { exact: true }).fill("3.00");
  await page.locator("#capture-description").fill("Snack");
  await page.getByRole("button", { name: "Alex Ledger" }).click();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await page.goto("/approvals");
  await page.getByRole("button", { name: "Waiting for others" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Nothing in this view")).toBeVisible();

  await page.goto("/activity");
  await page.getByRole("link", { name: /Coffee/ }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.locator("#capture-description").fill("Coffee pending edit");
  await page.getByRole("button", { name: "Alex Ledger" }).click();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page.getByRole("heading", { name: "Coffee", exact: true })).toBeVisible();
  await expect(page.getByText("Proposed: Coffee pending edit")).toBeVisible();
  await page.goto("/activity");
  await expect(page.getByRole("link", { name: /Coffee/ })).toBeVisible();
  await page.goto("/approvals");
  await page.getByRole("button", { name: "Waiting for others" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(page.getByText("Nothing in this view")).toBeVisible();
  await page.goto("/activity");
  await page.getByRole("link", { name: /Coffee/ }).click();
  await page.evaluate(() => { for (const key of Object.keys(sessionStorage)) if (key.startsWith("annoying-real-edit")) sessionStorage.removeItem(key); });
  await page.getByRole("button", { name: "Edit" }).click();
  const detail = page.url();
  const expenseId = detail.split("/").pop() ?? "";
  const ownerContext = (await (await page.request.get("/api/app/context")).json()) as { user: { id: string }; active: { id: string } };
  const householdId = ownerContext.active.id;
  const loaded = await page.request.get(`/api/expenses/${expenseId}?householdId=${householdId}`);
  const observed = ((await loaded.json()) as { expense: { currentRevisionId: string } }).expense.currentRevisionId;
  const stale = await page.request.post("/api/expenses", { data: { householdId, operation: "update", expenseId, expectedRevisionId: observed, idempotencyKey: `stale-${Date.now()}`, content: { ledgerAmountMinor: 500, ledgerCurrency: "AUD", expenseDate: today, originalText: "Coffee", description: "Coffee updated elsewhere", frequency: "unknown", expectation: "unknown", participantUserIds: [ownerContext.user.id] } }, headers: origin });
  expect(stale.status()).toBe(200);
  await page.locator("#capture-description").fill("Coffee from the form");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText(/changed since it was loaded/i).first()).toBeVisible();
  await expect(page.locator("#capture-description")).toHaveValue("Coffee from the form");

  await page.goto(`/expenses/${expenseId}`);
  await expect(page.getByRole("heading", { name: "Coffee updated elsewhere" })).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Submit deletion" }).click();
  await alexPage.goto("/approvals");
  await alexPage.getByRole("button", { name: "Needs my approval" }).click();
  await alexPage.getByRole("button", { name: "Reject" }).first().click();
  await alexPage.getByRole("button", { name: "Reject" }).first().click();
  await expect(alexPage.getByText("Nothing in this view")).toBeVisible();
  await caseyPage.goto("/approvals");
  await caseyPage.getByRole("button", { name: "Approve" }).first().click();
  await expect(caseyPage.getByText("Nothing in this view")).toBeVisible();
  await page.goto("/activity");
  await expect(page.getByRole("link", { name: /Coffee/ })).toHaveCount(0);
  await page.goto(`/expenses/${expenseId}`);
  await page.getByRole("button", { name: "Restore to spending" }).click();
  await caseyPage.goto("/approvals");
  await caseyPage.getByRole("button", { name: "Approve" }).first().click();
  await expect(caseyPage.getByText("Nothing in this view")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Confirmed expense")).toBeVisible();

  await page.goto("/settings/categories");
  await page.getByRole("listitem").filter({ hasText: "Picnic basket" }).getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Picnic basket · archived")).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: "Hamper" }).getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Hamper · archived")).toBeVisible();
  await page.goto("/activity");
  await page.getByRole("link", { name: /Basket/ }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.locator("#capture-category option", { hasText: "Picnic basket (archived)" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Hamper archived" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Cancel expense" }).click();
  await page.goto("/capture");
  await expect(page.locator("#capture-category option", { hasText: "Groceries" })).toBeAttached();
  await expect(page.locator("#capture-category option", { hasText: "Picnic basket" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Hamper/ })).toHaveCount(0);
  const memberCurrency = await alexPage.request.post("/api/currency-periods", { data: { householdId, currency: "EUR", effectiveFrom: today }, headers: origin });
  expect(memberCurrency.status()).toBe(403);
  const sameDay = await page.request.post("/api/currency-periods", { data: { householdId, currency: "EUR", effectiveFrom: today }, headers: origin });
  expect(sameDay.status()).toBe(400);
  await page.goto("/settings");
  await page.getByLabel("New currency").selectOption("USD");
  await page.getByRole("button", { name: /Next household day/ }).click();
  await page.getByRole("button", { name: "Schedule currency change" }).click();
  await expect(page.getByText(/Scheduled: USD/)).toBeVisible();
  await page.goto("/activity");
  await page.getByRole("button", { name: "All time" }).click();
  await page.getByRole("link", { name: /Yesterday ferry/ }).click();
  await expect(page.getByRole("heading", { name: "Yesterday ferry" })).toBeVisible();
  await expect(page.getByText("NZD 12.50", { exact: true })).toBeVisible();

  await page.getByRole("combobox", { name: "Current household" }).click();
  await page.getByRole("option", { name: /Test Household/ }).click();
  await expect(page.getByRole("combobox", { name: "Current household" })).toContainText("Test Household");
  await expect(page.getByText("Expense not found.")).toBeVisible();
  await page.goto("/");
  await expect(page.getByText(/Test Household · real household/)).toBeVisible();
  await expect(page.getByText("No expenses yet")).toBeVisible();
  await expect(page.getByRole("link", { name: /Books/ })).toHaveCount(0);
  const households = ((await (await page.request.get("/api/app/context")).json()) as { households: Array<{ id: string; name: string }> }).households;
  const foreignId = households.find((item) => item.name === "Test Household")?.id;
  const deniedExpenses = await alexPage.request.get(`/api/expenses?householdId=${foreignId}&currency=NZD`);
  const deniedNotes = await alexPage.request.get(`/api/notifications?householdId=${foreignId}`);
  expect(deniedExpenses.status()).toBe(403);
  expect(deniedNotes.status()).toBe(403);
  await page.getByRole("combobox", { name: "Current household" }).click();
  await page.getByRole("option", { name: /Ledger House/ }).click();
  const ledgerContext = (await (await page.request.get("/api/app/context")).json()) as { active: { id: string }; members: Array<{ id: string; name: string }> };
  const alexId = ledgerContext.members.find((member) => member.name === "Alex Ledger")?.id;
  const removed = await page.request.delete(`/api/members/${alexId}`, { data: { householdId: ledgerContext.active.id }, headers: origin });
  expect(removed.ok()).toBeTruthy();
  await alexPage.reload();
  await expect(alexPage.getByRole("heading", { name: "Account access restricted" })).toBeVisible();
  await page.getByRole("link", { name: "Settings", exact: true }).first().click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.goto("/activity");
  await expect(page).toHaveURL(/\/login/);

  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@example.test");
  await page.getByRole("textbox", { name: "Password" }).fill("owner-password-1234");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("combobox", { name: "Current household" }).click();
  await page.getByRole("option", { name: /Ledger House/ }).click();
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/capture");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    expect(overflow, `${width}px capture overflow`).toBeTruthy();
    await page.screenshot({ path: `artifacts/m43-review/capture-${width}.png`, fullPage: true });
    await page.goto("/activity");
    const activityOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    expect(activityOverflow, `${width}px activity overflow`).toBeTruthy();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.screenshot({ path: "artifacts/m43-review/home-desktop.png", fullPage: true });
  await alex.close();
  await casey.close();
});

async function createInvite(page: import("@playwright/test").Page) {
  const responsePromise = page.waitForResponse((response) => response.url().includes("/api/invitations") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Create invitation" }).click();
  const payload = (await (await responsePromise).json()) as { url?: string };
  expect(payload.url).toContain("/invite");
  return payload.url!;
}

async function joinHousehold(page: import("@playwright/test").Page, url: string, name: string, email: string, password: string) {
  await page.goto(url);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: /Join Ledger House/ }).click();
  await expect(page).toHaveURL(/\/$/);
}

function previousDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day - 1));
  return date.toISOString().slice(0, 10);
}

async function ownerContextId(response: Awaited<ReturnType<import("@playwright/test").APIRequestContext["get"]>>) {
  return ((await response.json()) as { active: { id: string } }).active.id;
}
