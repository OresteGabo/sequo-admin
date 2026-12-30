/* Runs against a same-origin fixture build. No provider, staging or production calls. */
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer-core");
let expired = false;
let deny = false;
let loseAcknowledgement = false;
let writes = 0;
let applied = 0;
let firstIntent;
let requestLog = [];
let workforce = "SequoSalaried";
const revision = "2026-11-08T08:00:00.123456Z";
const courierReference = "TZ9-X8W-791";
const rider = () => ({
  id: "courier-fixture",
  publicReference: courierReference,
  userId: "rider-user",
  displayName: "Local fixture rider",
  status: "ACTIVE",
  workforceType: workforce,
  activeMissionCount: 0,
  updatedAt: applied ? "2026-11-08T08:01:00.123456Z" : revision,
});
const orders = ["C00-000-1TV", "C00-000-2SX", "C00-000-38E", "C00-000-4ZH"].map((publicReference, index) => ({
  id: `order-fixture-${index + 1}`,
  publicReference,
  customerId: "fixture-customer",
  serviceLevel: "STANDARD",
  route: "HOME_DELIVERY",
  fulfillmentPriority: "NORMAL",
  customerFacingStatus: `Synthetic order ${index + 1}`,
  itemSubtotalCfa: 1200,
  deliveryFeeCfa: 400,
  totalCfa: 1600,
  paymentProvider: "MOBILE_MONEY",
  paymentStatus: "PAID",
  orderStatus: "CONFIRMED",
  createdAt: revision,
  updatedAt: revision,
}));
let ordersToServe = orders;
const merchants = ["V00-000-15S", "V00-000-26Z", "V00-000-3QC", "V00-000-40K"].map((publicReference, index) => ({
  id: `merchant-fixture-${index + 1}`,
  publicReference,
  name: `Synthetic merchant ${index + 1}`,
  status: "ACTIVE",
  commissionRateBps: 1500,
}));
const snapshot = {
  generatedAt: revision,
  merchantFulfillment: { sellerBacklog: 8, readyForPickup: 3 },
  deliveryCapacity: {
    activeMissions: 12,
    pausedCouriers: 0,
    problemMissions: [],
  },
  relayOperations: { delayedParcels: 0, problemParcels: 0 },
  returnBottlenecks: {
    returnsWaitingRelayAction: 1,
    returnsWaitingSequoCollection: 2,
    returnsInProblem: 0,
    returnsAwaitingHandoff: 4,
    returnsAwaitingInspection: 1,
  },
  payoutQueue: { merchantPayoutCandidates: 2 },
};
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://fixture");
  if (!url.pathname.startsWith("/api/")) {
    const relative =
      url.pathname.startsWith("/assets/") || url.pathname.startsWith("/brand/")
        ? url.pathname.slice(1)
        : "index.html";
    const file = path.join(process.cwd(), "dist", relative);
    if (!fs.existsSync(file)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader(
      "Content-Type",
      file.endsWith(".js")
        ? "text/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : file.endsWith(".svg")
            ? "image/svg+xml"
          : file.endsWith(".png")
            ? "image/png"
            : "text/html",
    );
    res.end(fs.readFileSync(file));
    return;
  }
  requestLog.push({ path: url.pathname, method: req.method });
  res.setHeader("Content-Type", "application/json");
  if (expired) {
    res.statusCode = 401;
    res.end('{"message":"Session expired"}');
    return;
  }
  const token = req.headers.authorization;
  let result = {};
  if (url.pathname === "/api/auth/me")
    result = {
      id: "admin-fixture",
      displayName: "Fixture operator",
      email: "operator@example.invalid",
      active: true,
      provider: "EMAIL",
      roles:
        token === "Bearer nonadmin" ? ["CUSTOMER"] : ["ADMIN", "SUPER_ADMIN"],
    };
  else if (url.pathname === "/api/admin-auth/development-access")
    result = { enabled: true, mode: "LOCAL_DEVELOPMENT" };
  else if (url.pathname === "/api/admin/web/overview")
    result = { totals: { orders: 148 } };
  else if (url.pathname === "/api/admin/monitoring/operations")
    result = snapshot;
  else if (url.pathname === "/api/admin/web/orders") result = ordersToServe;
  else if (url.pathname === "/api/admin/web/orders/queue") {
    const query = url.searchParams.get("q")?.trim().toUpperCase() ?? "";
    const rows = ordersToServe.filter(order => order.publicReference.includes(query))
      .map(order => ({ ...order, queueSignals: [] }));
    result = { rows, page: 0, pageSize: 50, total: rows.length, pendingCount: 0, attentionCount: 0,
      evaluatedAt: revision, nextDeadlineAt: null };
  }
  else if (url.pathname === "/api/admin/web/merchants/search") {
    const query = url.searchParams.get("q") ?? "";
    result = { items: merchants.filter(({ name }) => name.toLowerCase().includes(query.toLowerCase())), page: 0, limit: 50, hasNext: false };
  }
  else if (url.pathname === "/api/admin/web/partner-applications/pending-counts")
    result = { RIDER: 0, VENDOR: 0, HUB: 0 };
  else if (url.pathname === "/api/admin/web/rider-roster")
    result = { riders: [{ ...rider(), dispatchStatus: "AVAILABLE", paused: false, missions: [], completedMissionCount: 0 }] };
  else if (url.pathname === "/api/references/resolve") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    assert.equal(req.method, "POST");
    assert.deepEqual(JSON.parse(raw), { kind: "COURIER", reference: "courier-fixture", legacyId: true });
    result = { kind: "COURIER", id: "courier-fixture", publicReference: courierReference };
  }
  else if (url.pathname === "/api/admin/web/couriers/courier-fixture")
    result = {
      courier: rider(),
      payOverview: {},
      history: applied
        ? [{ actorUserId: "admin-fixture", reason: firstIntent.reason }]
        : [],
    };
  else if (url.pathname === "/api/admin/web/couriers/courier-fixture/workforce") {
    assert.equal(token, "Bearer fixture-access");
    assert.equal(req.method, "PUT");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    writes++;
    if (deny) {
      res.statusCode = 403;
      result = { message: "This role cannot change workforce" };
    } else {
      assert.equal(
        body.expectedUpdatedAt,
        revision,
        "Exact server precision is preserved",
      );
      assert.equal(body.workforceType, "Freelancer");
      if (firstIntent)
        assert.deepEqual(
          body,
          firstIntent,
          "A retry must preserve every original field and key",
        );
      else {
        firstIntent = body;
        workforce = "Freelancer";
        applied++;
      }
      if (loseAcknowledgement) {
        loseAcknowledgement = false;
        res.statusCode = 503;
        res.end('{"message":"The operation acknowledgement was interrupted"}');
        return;
      }
      result = {
        record: rider(),
        operation: { id: "one-operation", actorUserId: "admin-fixture" },
      };
    }
  } else {
    res.statusCode = 404;
    result = { message: "Fixture route not configured" };
  }
  res.end(JSON.stringify(result));
});
(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await puppeteer.launch({
    executablePath:
      process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--no-sandbox"],
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  async function pageFor(token, width = 1440) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.setViewport({ width, height: 1000 });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on("request", (request) =>
      request.url().startsWith(origin) ? request.continue() : request.abort(),
    );
    if (token)
      await page.evaluateOnNewDocument((token) => {
        sessionStorage.setItem("sequo_admin_access_token", token);
        sessionStorage.setItem("sequo_admin_refresh_token", "fixture-refresh");
      }, token);
    await page.goto(origin);
    return page;
  }
  async function clickText(page, selector, text) {
    await page.evaluate(
      (selector, text) => {
        const button = [...document.querySelectorAll(selector)].find(
          (element) => element.textContent.trim().includes(text),
        );
        if (!button) throw new Error(`Missing control: ${text}`);
        button.click();
      },
      selector,
      text,
    );
  }
  async function openRiderDetails(page) {
    await page.waitForFunction((reference) =>
      document.querySelector('.roster-profile')?.textContent.includes(reference),
      {}, courierReference,
    );
    const response = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/api/admin/web/couriers/courier-fixture" && response.ok(),
    );
    await clickText(page, ".roster-actions button", "Rider details");
    await response;
    await page.waitForSelector('.workspace-layer select[aria-label="Choose service action"]:enabled, .pending-action-tools');
  }
  async function checkSelectableRows(page, section, label, details) {
    await clickText(page, ".nav-button", section);
    const list = `.table[aria-label="${label}"]`;
    const rows = `${list} .selectable-row`;
    await page.waitForFunction((selector) => document.querySelectorAll(selector).length === 4, {}, rows);
    await page.mouse.move(0, 0);
    const rowState = () => page.$$eval(rows, async elements => {
      await Promise.all(elements.flatMap(row => row.getAnimations()).map(animation => animation.finished.catch(() => {})));
      return elements.map(row => ({
        current: row.getAttribute("aria-current") === "true",
        background: getComputedStyle(row).backgroundColor,
      }));
    });
    const initial = await rowState();
    assert.deepEqual(initial.map(({ current }) => current), [true, false, false, false], `${section} highlights the default detail record`);
    assert.equal(initial[1].background, initial[3].background, `${section} repeats its row stripes`);
    assert.notEqual(initial[1].background, initial[2].background, `${section} alternates non-selected row backgrounds`);
    assert.notEqual(initial[0].background, initial[1].background, `${section} selection differs from the even stripe`);
    assert.notEqual(initial[0].background, initial[2].background, `${section} selection differs from the odd stripe`);

    await (await page.$$(rows))[1].click();
    await page.waitForFunction((text) => document.querySelector(".record-preview")?.textContent.includes(text), {}, details[1]);
    await (await page.$$(rows))[1].hover();
    const afterClick = await rowState();
    assert.deepEqual(afterClick.map(({ current }) => current), [false, true, false, false], `${section} moves selection on click`);
    assert.equal(afterClick[1].background, initial[0].background, `${section} selection style takes precedence over hover and stripe`);

    await (await page.$$(rows))[2].focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction((text) => document.querySelector(".record-preview")?.textContent.includes(text), {}, details[2]);
    assert.deepEqual((await rowState()).map(({ current }) => current), [false, false, true, false], `${section} selection works with the keyboard`);
  }
  async function checkOrderSelectionAfterFilteringAndRefresh(page) {
    const rows = '.table[aria-label="Order list"] .selectable-row';
    const orderSearch = 'input[aria-label="Search orders by reference"]';
    await page.locator(orderSearch).fill(orders[0].publicReference);
    await page.waitForFunction((selector, reference) => {
      const current = document.querySelectorAll(selector);
      return current.length === 1 && current[0].getAttribute("aria-current") === "true" && current[0].textContent.includes(reference);
    }, {}, rows, orders[0].publicReference);
    await page.$eval(orderSearch, (input) => input.select());
    await page.keyboard.press("Backspace");
    await page.waitForFunction((selector, reference) => {
      const current = document.querySelectorAll(selector);
      return current.length === 4 && current[2].getAttribute("aria-current") === "true" && current[2].textContent.includes(reference);
    }, {}, rows, orders[2].publicReference);

    ordersToServe = [orders[0], orders[2], orders[1], orders[3]];
    await page.click('[aria-label="Refresh workspace"]');
    await page.waitForFunction((selector, reference) => {
      const current = document.querySelectorAll(selector);
      return current.length === 4 && current[1].getAttribute("aria-current") === "true" && current[1].textContent.includes(reference);
    }, {}, rows, orders[2].publicReference);
    assert.ok(await page.$eval('.orders-split-panel .record-preview',
      (preview, reference) => preview.textContent.includes(reference), orders[2].publicReference));
  }
  try {
    const anonymous = await pageFor(null, 390);
    await anonymous.waitForSelector(".auth-shell");
    assert.equal(await anonymous.$(".sidebar"), null);
    assert.equal(await anonymous.$(".nav-button"), null);
    assert.equal(
      await anonymous.$(".development-entry"),
      null,
      "Production bundle cannot expose development entry, even when a fixture claims enabled",
    );
    assert.equal(requestLog.length, 0, "No operational reads before sign-in");
    await anonymous.click('.auth-topline button[lang="fr"]');
    await anonymous.waitForFunction(() =>
      document.documentElement.lang === "fr" &&
      document.querySelector(".auth-heading h2")?.textContent === "Bon retour",
    );
    assert.ok(
      await anonymous.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await anonymous.close();
    const outsider = await pageFor("nonadmin");
    await outsider.waitForSelector(".auth-shell .error-text");
    assert.equal(await outsider.$(".sidebar"), null);
    assert.equal(
      await outsider.evaluate(() =>
        sessionStorage.getItem("sequo_admin_access_token"),
      ),
      null,
    );
    assert.equal(
      requestLog.filter((request) => request.path.startsWith("/api/admin/web/"))
        .length,
      0,
    );
    await outsider.close();
    const page = await pageFor("fixture-access", 1440);
    await page.waitForSelector(".sidebar");
    await page.waitForFunction(
      () =>
        document.querySelector(".metric-card > strong")?.textContent === "148",
    );
    const dashboardQueues = await page.evaluate(() => ({
      handoff: [...document.querySelectorAll(".metric-card")]
        .find(card => card.querySelector(".metric-label")?.textContent.includes("Returns awaiting handoff"))
        ?.querySelector("strong")?.textContent,
      attention: Object.fromEntries([...document.querySelectorAll(".attention-item")]
        .map(item => [item.querySelector("strong")?.textContent, item.querySelector("b")?.textContent])),
    }));
    assert.equal(dashboardQueues.handoff, "4", "Actual return requests are not replaced by or added to legacy parcel counts");
    assert.equal(dashboardQueues.attention["Returns to review"], "1", "Inspection has its own persisted queue");
    assert.equal(dashboardQueues.attention["Merchant payouts"], "2", "Finance count is explicitly limited to merchant payouts");
    assert.equal(dashboardQueues.attention["Payment follow-up"], undefined);

    const nextOverview = () => page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/api/admin/web/overview" && response.ok(),
    );
    await Promise.all([
      nextOverview(),
      page.click('[aria-label="Refresh workspace"]'),
    ]);
    await page.waitForSelector('[aria-label="Refresh workspace"]:enabled');
    await page.click('.topbar button[lang="fr"]');
    await page.waitForFunction(() =>
      document.documentElement.lang === "fr" &&
      document.querySelector(".page-heading h1")?.textContent?.trim() === "Vue d’ensemble des opérations" &&
      document.querySelector('.topbar button[lang="fr"]')?.getAttribute("aria-pressed") === "true",
    );
    assert.equal(await page.$eval(".metric-card > strong", (el) => el.textContent), "148");
    await Promise.all([
      nextOverview(),
      page.click('[aria-label="Actualiser l’espace de travail"]'),
    ]);
    await clickText(page, ".nav-button", "Commandes");
    await page.reload();
    await page.waitForFunction(() =>
      document.documentElement.lang === "fr" &&
      document.querySelector(".page-heading h1")?.textContent?.trim() === "Commandes" &&
      location.pathname === "/orders" && !location.hash,
    );
    await clickText(page, ".nav-button", "Livreurs");
    await page.waitForFunction(() =>
      document.querySelector(".page-heading h1")?.textContent?.trim() === "Livreurs" &&
      document.querySelector(".roster-profile")?.textContent.includes("Local fixture rider"),
    );
    await page.click('.topbar button[lang="en"]');
    await page.waitForFunction(() =>
      document.documentElement.lang === "en" &&
      document.querySelector(".page-heading h1")?.textContent?.trim() === "Riders",
    );

    await checkSelectableRows(page, "Orders", "Order list", orders.map(({ publicReference }) => publicReference));
    await checkOrderSelectionAfterFilteringAndRefresh(page);
    await checkSelectableRows(page, "Merchants", "Merchant list", merchants.map(({ name }) => name));

    await page.keyboard.down("Control");
    await page.keyboard.press("k");
    await page.keyboard.up("Control");
    await page.waitForSelector(".command-dialog");
    assert.equal(
      await page.evaluate(() =>
        document.activeElement.getAttribute("aria-label"),
      ),
      "Find a workspace",
    );
    await page.type('[aria-label="Find a workspace"]', "Riders");
    await clickText(page, ".command-results button", "Riders");
    await page.waitForFunction(() =>
      document.body.innerText.includes("Local fixture rider"),
    );
    await openRiderDetails(page);
    await page.select('.workspace-layer select[aria-label="Choose service action"]', "workforce");
    await page.evaluate(() => {
      const field = [...document.querySelectorAll(".action-form label")]
        .find((label) => label.textContent.includes("Workforce"))
        .querySelector("select");
      field.value = "Freelancer";
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.evaluate(() => {
      const field = [...document.querySelectorAll(".action-form label")]
        .find((label) => label.textContent.includes("Change reason"))
        .querySelector("textarea");
      field.value = "Recorded local fixture authorization";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clickText(page, ".action-form button", "Review action");
    const controlDialog = '[aria-labelledby="control-confirm-title"]';
    await page.waitForFunction((selector) =>
      document.activeElement.closest(selector) && document.activeElement.textContent.trim() === "Cancel",
      {}, controlDialog,
    );
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    assert.ok(
      await page.evaluate(() =>
        document.activeElement.textContent.includes("Confirm action"),
      ),
    );
    await clickText(page, `${controlDialog} button`, "Cancel");
    assert.equal(writes, 0);
    await clickText(page, ".action-form button", "Review action");
    loseAcknowledgement = true;
    await clickText(page, `${controlDialog} button`, "Confirm action");
    await page.waitForSelector(".pending-action-tools");
    assert.equal(writes, 1);
    assert.equal(applied, 1);
    await page.reload();
    await openRiderDetails(page);
    await page.waitForSelector(".pending-action-tools");
    assert.equal(writes, 1, "Reload never replays a write");
    assert.ok(
      await page.$eval(
        ".action-form fieldset",
        (fieldset) => fieldset.disabled,
      ),
    );
    await clickText(page, ".pending-action-tools button", "Review and retry the same action");
    await clickText(page, `${controlDialog} button`, "Confirm action");
    await page.waitForFunction(() =>
      document.body.innerText.includes(
        "Action confirmed. This record is up to date.",
      ),
    );
    assert.equal(writes, 2);
    assert.equal(
      applied,
      1,
      "Server fixture canonical key produces one operation",
    );
    assert.equal(await page.$(".pending-action-tools"), null);
    assert.ok(
      await page.$eval(
        ".action-form fieldset",
        (fieldset) => fieldset.disabled,
      ),
      "Completed action does not expose a repeated tap",
    );
    await page.click(".workspace-layer-header button");
    await page.waitForSelector(".workspace-layer", { hidden: true });
    await page.setViewport({ width: 390, height: 844 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Compact workspace does not overflow",
    );
    await page.waitForFunction(
      () =>
        document.querySelector(".sidebar")?.getBoundingClientRect().right <= 1,
    );
    assert.ok(
      await page.$eval(
        ".sidebar",
        (sidebar) => sidebar.getBoundingClientRect().right <= 1,
      ),
      "Mobile navigation is closed by default",
    );
    await page.click('[aria-label="Open navigation"]');
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.ok(await page.$(".nav-scrim"));
    await page.click('.sidebar [aria-label="Close navigation"]');
    await page.waitForSelector(".nav-scrim", { hidden: true });
    await page.setViewport({ width: 1440, height: 1000 });
    await new Promise((resolve) => setTimeout(resolve, 250));
    await page.screenshot({
      path: "/tmp/sequo-admin-controls-desktop.png",
      fullPage: true,
    });
    // A forbidden mutation retains the verified session and shows the Admin permission message.
    const denied = await pageFor("fixture-access");
    await denied.waitForSelector(".sidebar");
    await clickText(denied, ".nav-button", "Riders");
    await denied.waitForFunction(() =>
      document.body.innerText.includes("Local fixture rider"),
    );
    await openRiderDetails(denied);
    await denied.select('.workspace-layer select[aria-label="Choose service action"]', "workforce");
    await denied.evaluate(() => {
      const field = [...document.querySelectorAll(".action-form label")]
        .find((label) => label.textContent.includes("Change reason"))
        .querySelector("textarea");
      field.value = "Denied local test";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clickText(denied, ".action-form button", "Review action");
    deny = true;
    await clickText(denied, `${controlDialog} button`, "Confirm action");
    await denied.waitForFunction(() =>
      document.querySelector(".workspace-layer [role=alert]")?.textContent.includes("Your account does not have access to this action."),
    );
    assert.ok(await denied.$(".sidebar"));
    assert.equal(writes, 3);
    assert.equal(applied, 1);
    await denied.click(".workspace-layer-header button");
    await denied.waitForSelector(".workspace-layer", { hidden: true });
    expired = true;
    await denied.click('[aria-label="Refresh workspace"]');
    await denied.waitForSelector(".auth-shell");
    assert.equal(await denied.$(".sidebar"), null);
    assert.equal(
      await denied.evaluate(() =>
        Object.keys(sessionStorage).some((key) =>
          key.startsWith("sequo_admin_control_pending:"),
        ),
      ),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS: sign-in isolation, production dev-entry exclusion, non-admin denial, English/French switching and persistence, manual refresh, real fixture counts, distinct return handoff/inspection queues and explicit merchant payout metric, order and merchant row striping and selection, keyboard search, confirmation cancellation/focus trap, exact revision/key retry across reload, one recorded operation, completed-tap lock, mobile navigation/width, scoped403 and expired-session clearing. Local HTTP fixtures only.",
    );
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => {
  console.error(error);
  server.close();
  server.closeAllConnections();
  process.exitCode = 1;
});
