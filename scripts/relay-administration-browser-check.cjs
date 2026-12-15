/* Exercises the built Admin against a local, synthetic relay API. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const puppeteer = require("puppeteer-core");
const { readWorkspaceSection } = require("../src/workspaceRoutes.ts");

const dist = fs.realpathSync(process.env.ADMIN_FIXTURE_DIST || path.join(process.cwd(), "dist"));
const now = "2026-11-08T12:00:00.123456Z";
const site = {
  id: "site-A", publicReference: "S00-012-33K", name: "Synthetic verified relay", status: "ACTIVE",
  operatorUserId: "operator-A", operatorDisplayName: "Fixture operator", operatorReference: "A00-012-3AR",
  latitude: 6.18, longitude: 1.22, city: "Lomé", neighborhood: "Central", landmark: null, updatedAt: now,
};
const grids = [
  { id: "grid-A", relayPointId: site.id, gridCode: "A", label: "Main locker bank", active: true, updatedAt: now },
  { id: "grid-B", relayPointId: site.id, gridCode: "B", label: "Side locker bank", active: true, updatedAt: now },
];
const parcelReference = require("../src/humanReference.ts").encodeReference("PARCEL", "000001");
const locker = (id, lockerCode, gridId = "grid-A", status = "AVAILABLE") => ({
  id, lockerCode, relayPointId: site.id, relayLockerGridId: gridId, status, updatedAt: now,
  hasRecordedCustody: status === "OCCUPIED", availabilityReason: null, parcelReference: status === "OCCUPIED" ? parcelReference : null,
});
const slots = [
  locker("slot-B", "B1", "grid-A", "OCCUPIED"),
  ...["A2", "A3", "A4", "A5", "B2", "B3", "B4", "B5", "C1", "C2", "C3", "C4", "C5"]
    .map(code => locker(`slot-${code}`, code)),
  locker("slot-C", "X1", "grid-B"),
  locker("slot-D", "X2", "grid-B"),
];
const secondSite = {
  ...site, id: "site-B", name: "Harbor relay", neighborhood: "Bè-Kpota",
  operatorUserId: "operator-B", operatorDisplayName: "Harbor operator", publicReference: null,
};
const secondGrids = [
  { id: "harbor-main", relayPointId: secondSite.id, gridCode: "A", label: "Harbor lockers", active: true, updatedAt: now },
  { id: "harbor-paused", relayPointId: secondSite.id, gridCode: "B", label: "Harbor spare lockers", active: false, updatedAt: now },
];
const secondLocker = (id, code, status, gridId = secondGrids[0].id) => ({
  ...locker(id, code, gridId, status), relayPointId: secondSite.id,
});
const secondSlots = [
  secondLocker("harbor-free-1", "D1", "AVAILABLE"), secondLocker("harbor-free-2", "D2", "AVAILABLE"),
  secondLocker("harbor-occupied-1", "D3", "OCCUPIED"), secondLocker("harbor-occupied-2", "D4", "OCCUPIED"),
  { ...secondLocker("harbor-broken", "D5", "MAINTENANCE"), availabilityReason: "JAMMED_LOCK", hasRecordedCustody: true },
  secondLocker("harbor-paused", "E1", "AVAILABLE", secondGrids[1].id),
];
const mission = {
  id: "mission-A", publicReference: "D00-012-3YB", orderId: "order-A", relayPointId: site.id,
  status: "PICKED_UP_FROM_SELLER", destinationType: "RELAY_POINT", pickupAt: now, courierId: "courier-A", updatedAt: now,
};
const history = [], claims = new Map(), writes = [], errors = [], parcelSiteReads = [];
let revision = 0, failReadback = false, loseDeposit = false, expired = false;
const depositReady = (slot, banks) => slot.status === "AVAILABLE" && !slot.hasRecordedCustody &&
  banks.find(grid => grid.id === slot.relayLockerGridId)?.active === true;
function withCounts(row, lockers, banks) {
  return { ...row, lockerCounts: {
    available: lockers.filter(slot => depositReady(slot, banks)).length,
    occupied: lockers.filter(slot => slot.status === "OCCUPIED" || slot.hasRecordedCustody).length,
    broken: lockers.filter(slot => slot.status === "MAINTENANCE" && ["BROKEN_DOOR", "JAMMED_LOCK"].includes(slot.availabilityReason)).length,
    paused: lockers.filter(slot => slot.status === "AVAILABLE" && !slot.hasRecordedCustody &&
      banks.find(grid => grid.id === slot.relayLockerGridId)?.active === false).length,
  } };
}
const snapshot = (row = site, lockers = slots, banks = grids, events = history) => ({
  site: row, grids: banks, history: events,
  slots: lockers.map(slot => ({ ...slot, acceptsDeposits: depositReady(slot, banks) })),
});
const setupReads = [];
let heldSetupRead;
let directoryReads = 0;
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
  if (route === "/api/admin/web/relay-sites" && method === "GET") {
    directoryReads++;
    return json([withCounts(site, slots, grids), withCounts(secondSite, secondSlots, secondGrids)]);
  }
  if (route === "/api/admin/web/relay-sites/site-A" && method === "GET") return json({ site, history: [] });
  if (route === "/api/admin/web/relay-sites/site-B/setup") {
    setupReads.push(secondSite.id);
    return json(snapshot(secondSite, secondSlots, secondGrids, []));
  }
  if (route === "/api/admin/web/relay-sites/site-A/setup") {
    setupReads.push(site.id);
    if (failReadback && writes.length > 0) {
      failReadback = false;
      return json({ message: "Fixture readback unavailable" }, 503);
    }
    if (heldSetupRead) {
      const read = heldSetupRead;
      heldSetupRead = undefined;
      return read.then(status => status === 503 ? json({}, status) : json(snapshot()));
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
        assert.equal(body.gridId, "grid-A");
        slots.push({ ...locker("slot-A", body.lockerCode, body.gridId), updatedAt: site.updatedAt });
        after = { lockerId: "slot-A", lockerCode: body.lockerCode };
      } else if (route.includes("/grids/") && route.endsWith("/availability")) {
        const grid = grids.find(item => route.endsWith(`/grids/${item.id}/availability`));
        assert.equal(method, "PUT");
        assert.equal(body.expectedUpdatedAt, grid.updatedAt);
        assert.equal(typeof body.active, "boolean");
        action = "SET_GRID_AVAILABILITY";
        before = { gridId: grid.id, gridCode: grid.gridCode, active: String(grid.active) };
        grid.active = body.active;
        grid.updatedAt = stamp();
        after = { ...before, active: String(grid.active) };
      } else if (route.includes("/slots/") && route.endsWith("/availability")) {
        const slot = slots.find(item => route.endsWith(`/slots/${item.id}/availability`));
        assert.equal(method, "PUT");
        assert.equal(body.expectedUpdatedAt, slot.updatedAt);
        assert.equal(body.maintenanceReason, body.status === "MAINTENANCE" ? "BROKEN_DOOR" : undefined);
        action = "SET_SLOT_AVAILABILITY";
        before = { lockerId: slot.id, lockerCode: slot.lockerCode, status: slot.status, availabilityReason: slot.availabilityReason };
        slot.status = body.status;
        slot.availabilityReason = body.maintenanceReason ?? null;
        slot.updatedAt = stamp();
        after = { ...before, status: slot.status, availabilityReason: slot.availabilityReason };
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
        slot.hasRecordedCustody = true;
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
  const file = path.resolve(dist, "." + (readWorkspaceSection({ pathname, hash: "" }) ? "/index.html" : pathname));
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
    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem("sequo_admin_access_token", "admin-fixture");
      const currentTime = Date.now.bind(Date);
      let elapsed = 0;
      let hidden = false;
      Date.now = () => currentTime() + elapsed;
      Object.defineProperty(document, "visibilityState", {
        configurable: true, get: () => hidden ? "hidden" : "visible",
      });
      window.fixtureReturnToStaleTab = () => {
        hidden = true;
        document.dispatchEvent(new Event("visibilitychange"));
        elapsed += 61_000;
        hidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      };
    });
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
      await page.locator('.nav-button[href="/relay"]').click();
      if (!await pending()) {
        await page.waitForSelector('button[aria-label*="Synthetic verified relay"]', { visible: true });
        assert.equal(await page.$("#relay-tab-slots"), null, "Site tools stay behind a directory record");
        await click("Open site ›");
        await page.waitForFunction(() => document.querySelector("#relay-operational-controls h3")?.textContent === "Relay parcel custody");
        await page.waitForFunction(() => document.querySelector("#relay-operational-controls")?.textContent.includes("No records to show"));
        assert.ok(parcelSiteReads.includes(site.id), "Opening a site fetches its custody records");
        assert.ok(parcelSiteReads.every(id => id === site.id), "Parcel custody reads are scoped to the selected site");
      }
      await click("Lockers");
      await page.waitForSelector("#relay-panel-slots", { visible: true });
      await idle();
    };

    await page.goto(origin);
    await nav();
    assert.equal(await page.$eval("#relay-tab-slots", node => node.getAttribute("aria-selected")), "true");
    const lockerBoard = "#relay-panel-slots";
    const mainGrid = `${lockerBoard} .locker-group:first-child`;
    const sideGrid = `${lockerBoard} .locker-group:last-child`;
    const inspector = "#relay-locker-details";
    const openLocker = async (code, group = mainGrid) => page.evaluate((name, root) => {
      const tile = [...document.querySelectorAll(`${root} .locker-door`)].find(node => node.querySelector("strong").textContent === name);
      assertVisible(tile);
      tile.click();
      function assertVisible(node) { if (!node?.getClientRects().length) throw Error(`Missing locker ${name}`); }
    }, code, group);
    const lockerStatus = async (code, group = mainGrid) => page.evaluate((name, root) =>
      [...document.querySelectorAll(`${root} .locker-door`)].find(node => node.querySelector("strong").textContent === name)?.dataset.state, code, group);
    assert.equal(await lockerStatus("B1"), "OCCUPIED");
    const position = await page.$eval(`${mainGrid} li:has([data-state="OCCUPIED"])`, node => [node.style.gridRow, node.style.gridColumn]);
    assert.deepEqual(position, ["2", "1"], "The B1 door preserves its physical position");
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

    await click("Lockers");
    await click("+ Add locker");
    const slotDialog = "dialog[open]";
    await field("Locker code", "A1", slotDialog);
    await page.select(`${slotDialog} select`, "grid-A");
    await field("Reason for the next action", "Physical shelf verified and labelled", slotDialog);
    await click("Review change", slotDialog);
    await idle();
    assert.equal(claims.size, 2);
    assert.equal(await lockerStatus("A1"), "AVAILABLE");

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
    assert.equal(await lockerStatus("A1"), "OCCUPIED");
    await click("Activity");
    const activityText = await page.$eval("#relay-panel-activity", node => node.textContent);
    assert.match(activityText, /Parcel received/);
    assert.match(activityText, /A00-012-3AR/);
    assert.match(activityText, /Locker · A1/);
    assert.match(activityText, /Collected from merchant → Deposited at relay/);
    assert.doesNotMatch(activityText, /lockerId|missionId|parcelId|mission-A|parcel-A|PICKED_UP_FROM_SELLER/);

    await click("Lockers");
    await idle();
    await openLocker("B1");
    assert.match(await page.$eval(inspector, node => node.textContent), new RegExp(parcelReference));
    await click("Report an issue", inspector);
    await page.select(`${slotDialog} select`, "BROKEN_DOOR");
    await field("Reason for the next action", "Door hinge damaged during pickup", slotDialog);
    await click("Review change", slotDialog);
    await idle();
    assert.equal(await lockerStatus("B1"), "BROKEN");
    assert.match(await page.$eval(inspector, node => node.textContent), /Parcel stored/);
    assert.doesNotMatch(await page.$eval(inspector, node => node.textContent), /Restore locker/);
    if (process.env.RELAY_SCREENSHOT) await page.screenshot({ path: process.env.RELAY_SCREENSHOT, fullPage: true });

    await click("Pause grid", mainGrid);
    await field("Reason for the next action", "Safety check across the cabinet", slotDialog);
    await click("Review change", slotDialog);
    await idle();
    assert.equal(await lockerStatus("A2"), "GRID_INACTIVE");
    assert.equal(await lockerStatus("X1", sideGrid), "AVAILABLE");
    assert.equal(await lockerStatus("B1"), "BROKEN");
    assert.match(await page.$eval(mainGrid, node => node.textContent), /Parcels already stored can still be collected/);
    await click("Resume grid", mainGrid);
    await field("Reason for the next action", "Cabinet cleared after safety check", slotDialog);
    await click("Review change", slotDialog);
    await idle();
    assert.equal(await lockerStatus("A2"), "AVAILABLE");
    assert.equal(await lockerStatus("B1"), "BROKEN");

    const stored = slots.find(slot => slot.id === "slot-B");
    stored.hasRecordedCustody = false;
    stored.parcelReference = null;
    stored.updatedAt = stamp();
    const pauseGrid = `${mainGrid} .locker-group-heading button`;
    await page.focus(pauseGrid);
    let releaseSetupRead;
    heldSetupRead = new Promise(resolve => { releaseSetupRead = resolve; });
    const refreshingLocker = page.waitForRequest(request =>
      new URL(request.url()).pathname === "/api/admin/web/relay-sites/site-A/setup");
    await page.evaluate(() => window.fixtureReturnToStaleTab());
    try {
      await refreshingLocker;
      assert.equal(await page.$eval(pauseGrid, node => document.activeElement === node && !node.disabled), true,
        "Reading the selected relay point must leave the focused locker action available");
      assert.match(await page.$eval(inspector, node => node.textContent), /Locker B1/);
    } finally {
      releaseSetupRead(503);
    }
    await page.waitForFunction(() => [...document.querySelectorAll("#relay-panel-slots [role=status]")]
      .some(node => node.textContent.includes("Locker status could not be refreshed")));
    assert.equal(await page.$eval(pauseGrid, node => document.activeElement === node && !node.disabled), true);
    assert.match(await page.$eval(inspector, node => node.textContent), /Locker B1/);
    await page.evaluate(() => window.fixtureReturnToStaleTab());
    await page.waitForFunction(() => document.querySelector("#relay-locker-details")?.textContent.includes("Restore locker"));
    assert.match(await page.$eval(inspector, node => node.textContent), /Locker B1/);
    await click("Restore locker", inspector);
    await field("Reason for the next action", "Door repaired and empty locker checked", slotDialog);
    await click("Review change", slotDialog);
    await idle();
    assert.equal(await lockerStatus("B1"), "AVAILABLE");
    await page.click('.admin-language-switch button[aria-label="Français"]');
    await page.waitForFunction(() => document.querySelector("#relay-tab-slots")?.textContent.includes("Casiers"));
    assert.match(await page.$eval(inspector, node => node.textContent), /Casier B1.*Disponible/s);
    await page.click('.admin-language-switch button[aria-label="English"]');

    const switcherTrigger = ".relay-site-switcher-trigger";
    const switcherPopup = ".relay-site-switcher-popup";
    const switcherSearch = "#relay-site-switcher-search";
    const switcherOptions = `${switcherPopup} .relay-site-switcher-option`;
    const beforeOpen = directoryReads;
    const secondSiteReadsBefore = setupReads.filter(id => id === secondSite.id).length;
    // Simulate a deposit at another hub after its directory row was last loaded.
    secondSlots[0].status = "OCCUPIED";
    secondSlots[0].hasRecordedCustody = true;
    const countsRefreshed = page.waitForResponse(response => new URL(response.url()).pathname === "/api/admin/web/relay-sites" && response.ok());
    await page.click(switcherTrigger);
    await page.waitForSelector(switcherSearch, { visible: true });
    await countsRefreshed;
    assert.equal(await page.$eval(switcherTrigger, node => node.getAttribute("aria-expanded")), "true");
    assert.equal(await page.$$eval(switcherOptions, options => options.length), 2);
    const harborOption = `${switcherOptions}[data-site-id="site-B"]`;
    const harborChips = `${harborOption} .relay-site-switcher-counts`;
    await page.waitForFunction(selector => /4\s+occupied/i.test(document.querySelector(selector)?.textContent ?? ""), {}, harborChips);
    const harborCounts = await page.$eval(harborChips, node => node.textContent);
    for (const chip of [/1\s+available/i, /4\s+occupied/i, /1\s+broken/i, /1\s+paused/i]) assert.match(harborCounts, chip);
    assert.ok(directoryReads > beforeOpen, "The switcher refreshes the batched counts when opened");
    assert.equal(setupReads.filter(id => id === secondSite.id).length, secondSiteReadsBefore, "Opening the switcher does not fetch another hub's setup");

    if (process.env.RELAY_SWITCHER_SCREENSHOT) await page.screenshot({ path: process.env.RELAY_SWITCHER_SCREENSHOT, fullPage: true });

    await page.type(switcherSearch, "be-kpota");
    await page.waitForFunction(selector => document.querySelectorAll(selector).length === 1, {}, switcherOptions);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.siteId), secondSite.id);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".relay-site-switcher-trigger")?.textContent.includes("Harbor relay"));
    await page.waitForFunction(() => document.querySelector("#relay-panel-slots")?.textContent.includes("Harbor lockers"));
    assert.equal(await page.$eval("#relay-tab-slots", node => node.getAttribute("aria-selected")), "true");
    assert.doesNotMatch(await page.$eval("#relay-panel-slots", node => node.textContent), /Main locker bank|Locker B1/);

    await page.click(switcherTrigger);
    await page.waitForSelector(switcherSearch, { visible: true });
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval(switcherTrigger, node => node.getAttribute("aria-expanded")), "false");
    assert.equal(await page.evaluate(selector => document.activeElement?.matches(selector), switcherTrigger), true);

    await page.click('.admin-language-switch button[aria-label="Français"]');
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute("aria-label")?.includes("Changer de point relais"), {}, switcherTrigger);
    await page.click(switcherTrigger);
    await page.waitForSelector(switcherSearch, { visible: true });
    assert.match(await page.$eval(harborChips, node => node.textContent), /1 libre.*4 occupés.*1 en panne.*1 en pause/s);
    await page.keyboard.press("Escape");
    await page.click('.admin-language-switch button[aria-label="English"]');

    expired = true;
    await click("Refresh relay point");
    await page.waitForFunction(() => !document.querySelector(".relay-administration"));
    assert.deepEqual(errors, []);
    console.log("PASS: Relay workspace, hub switching and live counts, real status on the locker grid, site-scoped pause and resume, reasons, occupied locker issue, preserved parcel, stale-tab refresh, repair, bilingual labels, physical receipt retry, activity and expired-session clearing.");

  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
