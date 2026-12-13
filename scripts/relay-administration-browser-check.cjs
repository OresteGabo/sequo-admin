/* Exercises the built Admin against a local, synthetic relay API. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const puppeteer = require("puppeteer-core");

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), "dist"));
const now = "2026-11-08T12:00:00.123456Z";
const site = {
  id: "site-A", publicReference: "S00-012-33K", name: "Synthetic verified relay", status: "ACTIVE",
  operatorUserId: "operator-A", operatorDisplayName: "Fixture operator", operatorReference: "A00-012-3AR",
  latitude: 6.18, longitude: 1.22, city: "Lomé", neighborhood: "Central", landmark: null, updatedAt: now,
};
const slots = [{ id: "slot-B", relayPointId: site.id, lockerCode: "B1", status: "OCCUPIED", updatedAt: now }];
const mission = {
  id: "mission-A", publicReference: "D00-012-3YB", orderId: "order-A", relayPointId: site.id,
  status: "PICKED_UP_FROM_SELLER", destinationType: "RELAY_POINT", pickupAt: now, courierId: "courier-A", updatedAt: now,
};
const history = [], claims = new Map(), writes = [], errors = [], parcelSiteReads = [];
let revision = 0, failReadback = false, loseDeposit = false, expired = false;
const snapshot = () => ({ site, slots, history });
const stamp = () => new Date(Date.parse(now) + ++revision * 1000).toISOString();

function reply(request) {
  const { pathname: route, searchParams } = new URL(request.url());
  const method = request.method();
  const body = request.postData() ? JSON.parse(request.postData()) : undefined;
  const json = (value, status = 200) =>
    request.respond({ status, contentType: "application/json", body: JSON.stringify(value) });

  if (expired) return json({}, 401);
  if (route === "/api/auth/me") return json({
    id: "admin-fixture", email: "admin@fixture.invalid", provider: "EMAIL", status: "ACTIVE",
    active: true, roles: ["SUPER_ADMIN"],
  });
  if (route === "/api/admin/web/relay") return json({ parcels: [], storageFeeAssessmentCount: 0 });
  if (route === "/api/relay/parcels") {
    parcelSiteReads.push(searchParams.get("relayPointId"));
    return json([]);
  }
  if (route === "/api/admin/web/relay-sites" && method === "GET") return json([site]);
  if (route === "/api/admin/web/relay-sites/site-A" && method === "GET") return json({ site, history: [] });
  if (route === "/api/admin/web/relay-sites/site-A/setup") {
    if (failReadback && writes.length > 0) {
      failReadback = false;
      return json({ message: "Fixture readback unavailable" }, 503);
    }
    return json(snapshot());
  }
  if (route === "/api/delivery/missions") return json([mission]);
  if (route === "/api/delivery/missions/mission-A") return json(mission);
  if (route === "/api/delivery/missions/mission-wrong") return json({ ...mission, id: "mission-wrong", relayPointId: "site-B" });
  if (route === "/api/references/resolve" && method === "POST") {
    if (body.kind === "RELAY" && (body.legacyId ? body.reference === site.id : body.reference === site.publicReference)) {
      return json({ kind: "RELAY", id: site.id, publicReference: site.publicReference });
    }
    return json({}, 404);
  }
  if (route.startsWith("/api/admin/web/relay-sites/") && method !== "GET") {
    writes.push({ route, method, body });
    assert.ok(body.reason);
    assert.ok(body.idempotencyKey);
    assert.equal(body.actorUserId, undefined);
    const canonical = JSON.stringify({ route, method, body });
    let saved = claims.get(body.idempotencyKey);
    if (saved) {
      assert.equal(saved.canonical, canonical, "Retry must preserve the complete request including its revision");
    } else {
      let action, after, before = null;
      if (route.endsWith("/details")) {
        assert.equal(method, "PATCH");
        assert.equal(body.expectedUpdatedAt, site.updatedAt);
        action = "UPDATE_SITE";
        site.name = body.name;
        site.updatedAt = stamp();
        after = { name: site.name };
      } else if (route.endsWith("/slots")) {
        assert.equal(method, "POST");
        assert.equal(body.expectedUpdatedAt, site.updatedAt);
        action = "CREATE_SLOT";
        site.updatedAt = stamp();
        slots.push({ id: "slot-A", relayPointId: site.id, lockerCode: body.lockerCode, status: "AVAILABLE", updatedAt: site.updatedAt });
        after = { lockerId: "slot-A", lockerCode: body.lockerCode };
      } else if (route.endsWith("/deposits")) {
        assert.equal(method, "POST");
        assert.equal(body.physicalReceiptConfirmed, true);
        assert.equal(body.expectedMissionUpdatedAt, mission.updatedAt);
        const slot = slots.find(item => item.id === body.lockerId);
        assert.equal(slot.status, "AVAILABLE");
        assert.equal(body.expectedSlotUpdatedAt, slot.updatedAt);
        action = "SEQUO_DEPOSIT";
        before = { missionId: mission.id, lockerId: slot.id, status: mission.status };
        slot.status = "OCCUPIED";
        slot.updatedAt = stamp();
        mission.status = "DEPOSITED_AT_RELAY";
        mission.updatedAt = slot.updatedAt;
        after = { missionId: mission.id, lockerId: slot.id, status: mission.status, parcelId: "parcel-A" };
      } else {
        throw Error(`Unexpected fixture mutation ${method} ${route}`);
      }
      const operation = {
        id: `operation-${claims.size + 1}`, relayPointId: site.id, action, actorUserId: "admin-fixture",
        actorReference: "A00-012-3AR", reason: body.reason, idempotencyKey: body.idempotencyKey,
        before, after, createdAt: stamp(),
      };
      history.unshift(operation);
      saved = { canonical, operation };
      claims.set(body.idempotencyKey, saved);
    }
    if (route.endsWith("/deposits") && loseDeposit) {
      loseDeposit = false;
      return json({ message: "Fixture receipt acknowledgement lost after save" }, 503);
    }
    return json({ record: snapshot(), operation: saved.operation, parcelId: saved.operation.after.parcelId ?? null });
  }
  if (route === "/api/admin/web/overview") return json({ totals: { orders: 1 } });
  if (route === "/api/admin/monitoring/operations") return json({});
  if (route.endsWith("/sites") || route.endsWith("/parcels") || route.endsWith("/orders")) return json([]);
  return json({ message: "Fixture route unavailable" }, 404);
}

const formats = { ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  const file = path.resolve(dist, "." + (pathname === "/" ? "/index.html" : pathname));
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.statusCode = 404;
    return response.end();
  }
  response.setHeader("Content-Type", formats[path.extname(file)] || "text/html");
  response.end(fs.readFileSync(file));
});

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 1100 });
    page.setDefaultTimeout(7500);
    page.on("pageerror", error => errors.push(error.message));
    let confirm = false;
    page.on("dialog", dialog => { void (confirm ? dialog.accept() : dialog.dismiss()); });
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.origin !== origin) return void request.abort();
      if (!url.pathname.startsWith("/api/")) return void request.continue();
      Promise.resolve().then(() => reply(request)).catch(error => {
        errors.push(error.message);
        return request.abort().catch(() => {});
      });
    });
    await page.evaluateOnNewDocument(() => sessionStorage.setItem("sequo_admin_access_token", "admin-fixture"));
    const scope = ".relay-administration";
    const pending = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("sequo_relay_admin_pending:admin-fixture")));
    const idle = () => page.waitForFunction(() => {
      const button = [...document.querySelectorAll(".relay-site-context button")].find(node => node.textContent.trim() === "Refresh relay point");
      return button && !button.disabled;
    });
    const click = async (text, parent = scope) => {
      await page.waitForFunction((wanted, root) => [...document.querySelectorAll(`${root} button`)]
        .some(node => node.textContent.trim() === wanted && node.getClientRects().length && !node.disabled), {}, text, parent);
      await page.evaluate((wanted, root) => [...document.querySelectorAll(`${root} button`)]
        .find(node => node.textContent.trim() === wanted && node.getClientRects().length && !node.disabled).click(), text, parent);
    };
    const field = async (label, value, parent = scope) => {
      await page.evaluate((name, inputValue, root) => {
        const match = [...document.querySelectorAll(`${root} label`)]
          .find(node => node.textContent.trim().startsWith(name) && node.getClientRects().length);
        const input = match?.querySelector("input:not([type=checkbox]),textarea");
        if (!input) throw Error(`Missing visible field ${name}`);
        input.value = inputValue;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }, label, value, parent);
    };
    const isDisabled = (text, parent = scope) => page.evaluate((wanted, root) =>
      [...document.querySelectorAll(`${root} button`)].find(node => node.textContent.trim() === wanted && node.getClientRects().length)?.disabled,
    text, parent);
    const nav = async () => {
      await click("Relay points", "nav");
      if (!await pending()) {
        await page.waitForSelector('button[aria-label*="Synthetic verified relay"]', { visible: true });
        assert.equal(await page.$("#relay-tab-slots"), null, "Site tools stay behind a directory record");
        await click("Open site ›");
        await page.waitForFunction(() => document.querySelector("#relay-operational-controls h3")?.textContent === "Relay parcel custody");
        await page.waitForFunction(() => document.querySelector("#relay-operational-controls")?.textContent.includes("No records to show"));
        assert.ok(parcelSiteReads.includes(site.id), "Opening a site fetches its custody records");
        assert.ok(parcelSiteReads.every(id => id === site.id), "Parcel custody reads are scoped to the selected site");
      }
      await click("Slots");
      await page.waitForSelector("#relay-panel-slots", { visible: true });
      await idle();
    };

    await page.goto(origin);
    await nav();
    assert.equal(await page.$eval("#relay-tab-slots", node => node.getAttribute("aria-selected")), "true");
    assert.equal(await page.$('#relay-panel-slots button[aria-label="Manage slot B1"]'), null);
    await click("Site & operator");
    await click("Edit site details");
    await field("Name", "Synthetic updated relay");
    await field("Reason for the site update", "Verified location with partner");
    await click("Review site update");
    await idle();
    assert.equal(writes.length, 0, "Cancelled update sends no request");

    confirm = true;
    failReadback = true;
    await click("Review site update");
    await idle();
    assert.equal(claims.size, 1);
    assert.ok(await page.$(`${scope} .pending`));
    const original = await pending();
    await click("Retry saved action unchanged");
    await idle();
    assert.equal(claims.size, 1);
    assert.equal(await pending(), null);
    assert.equal(claims.get(original.body.idempotencyKey).operation.action, "UPDATE_SITE");
    await click("Manage operator assignment →");
    await page.waitForSelector("#relay-operational-controls", { visible: true });
    await page.waitForFunction(() => document.querySelector("#relay-operational-controls h3")?.textContent === "Relay assignment and history");

    await click("Slots");
    await click("+ Add slot");
    const slotDialog = "dialog[open]";
    await field("Location code", "A1", slotDialog);
    await field("Reason for the next action", "Physical shelf verified and labelled", slotDialog);
    await click("Review new location", slotDialog);
    await idle();
    assert.equal(claims.size, 2);
    assert.match(await page.$eval("#relay-panel-slots tbody", node => node.textContent), /A1\s*Available/);

    await click("Receive parcel");
    const receive = "#relay-panel-receive";
    await page.click(`${receive} .legacy-option input`);
    await field("Delivery reference", "mission-wrong", receive);
    await click("Find delivery", receive);
    await idle();
    assert.match(await page.$eval(receive, node => node.textContent), /this relay point is its destination/);
    await field("Delivery reference", "mission-A", receive);
    await click("Find delivery", receive);
    await idle();
    assert.equal(await isDisabled("Review SEQUO receipt and deposit", receive), true);
    await page.select(`${receive} select`, "slot-A");
    await page.click(`${receive} .relay-checkbox input`);
    assert.equal(await isDisabled("Review SEQUO receipt and deposit", receive), true);
    await field("Reason for receipt", "Package physically received at this relay", receive);
    confirm = false;
    await click("Review SEQUO receipt and deposit", receive);
    await idle();
    assert.equal(claims.size, 2, "Cancelled receipt sends no mutation");
    confirm = true;
    loseDeposit = true;
    await click("Review SEQUO receipt and deposit", receive);
    await idle();
    assert.equal(claims.size, 3);
    const frozenReceipt = await pending();
    assert.equal(frozenReceipt.action, "SEQUO_DEPOSIT");
    await page.reload();
    await nav();
    assert.ok(await page.$(`${scope} .pending`));
    await click("Retry saved action unchanged");
    await idle();
    assert.equal(claims.size, 3);
    assert.equal(await pending(), null);
    assert.match(await page.$eval("#relay-panel-slots tbody", node => node.textContent), /A1\s*Occupied/);
    await click("Activity");
    const activityText = await page.$eval("#relay-panel-activity", node => node.textContent);
    assert.match(activityText, /Parcel received/);
    assert.match(activityText, /A00-012-3AR/);
    assert.match(activityText, /Storage location · A1/);
    assert.match(activityText, /Collected from merchant → Deposited at relay/);
    assert.doesNotMatch(activityText, /lockerId|missionId|parcelId|mission-A|parcel-A|PICKED_UP_FROM_SELLER/);
    if (process.env.RELAY_SCREENSHOT) await page.screenshot({ path: process.env.RELAY_SCREENSHOT, fullPage: true });

    expired = true;
    await click("Refresh relay point");
    await page.waitForFunction(() => !document.querySelector(".relay-administration"));
    assert.deepEqual(errors, []);
    console.log("PASS: Relay tabs, operator workspace, site update cancellation and history retry, slot setup, site-matched receipt, physical proof and reason, frozen retry after reload, actor history, and expired-session clearing.");

  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
