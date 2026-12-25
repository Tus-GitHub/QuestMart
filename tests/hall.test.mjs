import test from "node:test";
import assert from "node:assert/strict";
import {
  ARRIVAL, COLUMNS, GATE_Z, HALF_WALL, LAB_HOME, LAND, PAD, PAVILIONS, PLACES, RADIUS, ROWS, SOLID, WALL_Z, arrivalFov, between, columnPlace,
  fromPavilion, gateCrossed, itemAt, keepIn, labAddress, padAt, push, readArrival, sellView, shelfPlan, spin, wheelColumns,
} from "../lib/hall/plan.mjs";
import { hallBootScript, pageName, WINDOW, whereTo } from "../lib/hall/stay.mjs";
import { artIds, artUrl, parseArt, withLargeArt } from "../lib/game-art.mjs";

test("resting columns are fully shown and evenly placed across the wall", () => {
  const places = Array.from({ length: COLUMNS }, (_, i) => columnPlace(i + 0.5));
  for (const { angle, show } of places) {
    assert.equal(show, 1);
    assert.ok(Math.abs(angle) < HALF_WALL);
  }
  for (let i = 1; i < COLUMNS; i++) assert.ok(places[i].angle > places[i - 1].angle, "left to right");
  assert.ok(columnPlace(-0.5).show === 0 && columnPlace(COLUMNS + 0.5).show === 0);
});

test("every item has exactly one place, on long and short shelves", () => {
  for (const [count, more] of [[1, false], [2, false], [13, false], [40, false], [78, false], [250, true]]) {
    const plan = shelfPlan(count, more);
    const seen = new Set();
    for (let c = 0; c < plan.first + plan.columns; c++)
      for (let r = 0; r < ROWS; r++) {
        const i = itemAt(plan, c, r);
        if (i >= 0 && i < count) assert.ok(!seen.has(i)), seen.add(i);
      }
    assert.equal(seen.size, count, `${count} items`);
    if (!more && count < COLUMNS * ROWS) assert.ok(plan.first + plan.columns <= COLUMNS, "a short shelf fits the wall");
  }
});

test("the wall settles on a whole column and never runs past its ends", () => {
  const settle = (reel, last, seconds = 6) => {
    for (let t = 0; t < seconds; t += 1 / 60) spin(reel, 1 / 60, last);
    return reel;
  };
  const one = { at: 0, speed: 0 };
  push(one, 3);
  settle(one, 50);
  assert.ok(Math.abs(one.at - Math.round(one.at)) < 0.01 && Math.abs(one.at - 3) <= 1, `about three columns, got ${one.at}`);
  const back = { at: 1, speed: 0 };
  push(back, -20);
  assert.ok(Math.abs(settle(back, 50).at) < 0.01);
  const end = { at: 48, speed: 0 };
  push(end, 40);
  assert.ok(Math.abs(settle(end, 50).at - 50) < 0.01);
});

test("wheels, trackpads and line-based browsers scroll by similar amounts", () => {
  const notch = wheelColumns({ deltaX: 0, deltaY: 100, deltaMode: 0 });
  assert.ok(notch > 1 && notch < 2);
  assert.ok(Math.abs(wheelColumns({ deltaX: 0, deltaY: 3, deltaMode: 1 }) - notch) < 0.1);
  assert.ok(wheelColumns({ deltaX: -80, deltaY: 4, deltaMode: 0 }) < 0, "sideways swipes count");
  assert.equal(wheelColumns({ deltaX: 0, deltaY: 1e6, deltaMode: 0 }), 6);
});

test("nobody walks through anything solid or off the island", () => {
  const toLine = (p, { ax, az, bx, bz }) => {
    const l = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
    const k = Math.min(1, Math.max(0, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / l));
    return Math.hypot(p.x - ax - (bx - ax) * k, p.z - az - (bz - az) * k);
  };
  for (let x = -52; x <= 52; x += 0.7)
    for (let z = -52; z <= 52; z += 0.7) {
      const p = keepIn(x, z);
      assert.ok(Math.hypot(p.x, p.z) <= LAND - 1.49, `in the lake at ${x}, ${z}`);
      for (const thing of SOLID) assert.ok(toLine(p, thing) >= thing.r - 1e-6, `inside something at ${x}, ${z}`);
      const d = Math.hypot(p.x, p.z - WALL_Z);
      const angle = Math.abs(Math.atan2(p.x, WALL_Z - p.z));
      assert.ok(angle >= HALF_WALL || d < RADIUS - 6.3 || d > RADIUS + 1.5, `in the wall at ${x}, ${z}`);
      if (Math.hypot(x, z) < LAND - 1.5) assert.ok(Math.hypot(p.x - x, p.z - z) < 5, "never thrown far");
    }
});

test("every place can be stood in, and walking on from it leads where it says", () => {
  for (const [name, { x, z }] of Object.entries(PLACES)) assert.deepEqual(keepIn(x, z), { x, z }, name);
  assert.deepEqual(keepIn(ARRIVAL.x, ARRIVAL.z), { x: ARRIVAL.x, z: ARRIVAL.z });
  for (const name of ["sell", "market"]) {
    const pad = fromPavilion(name, 0, PAD.z);
    assert.equal(padAt(pad.x, pad.z), name);
    assert.deepEqual(keepIn(pad.x, pad.z), pad, "the light on the floor is clear");
    assert.equal(padAt(PLACES[name].x, PLACES[name].z), null, "arriving does not switch it on by itself");
  }
  // Walking forward from in front of the sell screen, the way it looks, crosses the light.
  const { x, z, yaw } = PLACES.sell;
  const pad = fromPavilion("sell", 0, PAD.z);
  const step = Math.hypot(pad.x - x, pad.z - z);
  assert.ok(Math.hypot(x - Math.sin(yaw) * step - pad.x, z - Math.cos(yaw) * step - pad.z) < 1e-6);
  assert.ok(PAVILIONS.sell.x < 0 && PAVILIONS.market.x > 0);
  assert.equal(gateCrossed({ x: 0, z: GATE_Z - 0.2 }, { x: 0, z: GATE_Z + 0.1 }), true);
  assert.equal(gateCrossed({ x: 9, z: GATE_Z - 0.2 }, { x: 9, z: GATE_Z + 0.1 }), false, "past the gate, not through it");
  assert.equal(gateCrossed({ x: 0, z: GATE_Z + 0.2 }, { x: 0, z: GATE_Z - 0.1 }), false, "from behind");
});

test("turning towards something takes the shorter way round", () => {
  assert.ok(Math.abs(between(3, -3) - (Math.PI * 2 - 6)) < 1e-9);
  assert.ok(Math.abs(between(0.2, 0.5) - 0.3) < 1e-9);
});

test("the sell screen and the copy beside it fit the view on any screen", () => {
  for (const aspect of [0.46, 0.75, 1, 1.2, 1.6, 2.4]) {
    const view = sellView(aspect, 70);
    assert.equal(view.tall, aspect < 1.15);
    assert.ok(view.z > 1 && view.z < 16 && view.y > 0.5, `stands somewhere sensible at ${aspect}`);
  }
});

test("the first live frame is framed like the arrival picture", () => {
  assert.equal(arrivalFov(ARRIVAL.aspect), ARRIVAL.fov);
  assert.equal(arrivalFov(0.5), ARRIVAL.fov, "a tall screen shows the full height of the picture");
  const wide = arrivalFov(2.4);
  const across = Math.tan((wide * Math.PI) / 360) * 2.4;
  assert.ok(Math.abs(across - Math.tan((ARRIVAL.fov * Math.PI) / 360) * 1.6) < 1e-9, "a wide one the full width");
});

test("the way back leads to the TS Labs the visitor came from, and nowhere else", () => {
  assert.equal(labAddress("https://enter-tslabs.vercel.app/", "quest-mart.vercel.app"), "https://enter-tslabs.vercel.app/");
  assert.equal(labAddress("https://tslabs.dpdns.org/", "questmart.tslabs.dpdns.org"), "https://tslabs.dpdns.org/");
  assert.equal(labAddress("", "questmart.tslabs.dpdns.org"), "https://tslabs.dpdns.org/");
  assert.equal(labAddress("https://evil.example/", "quest-mart.vercel.app"), "https://enter-tslabs.vercel.app/");

  assert.equal(labAddress("https://tslabs.vercel.app/", "quest-mart.vercel.app"), LAB_HOME, "a stranger's site is never gone back to");
  assert.equal(labAddress("http://localhost:5190/", "quest-mart.vercel.app"), "https://enter-tslabs.vercel.app/");
  assert.equal(labAddress("http://localhost:5190/", "localhost"), "http://localhost:5190/");
  assert.deepEqual(readArrival("?from=tslabs&sound=off"), { fromLab: true, quiet: true, picture: false, page: "" });
  assert.deepEqual(readArrival(""), { fromLab: false, quiet: false, picture: false, page: "" });
});

test("artwork lookups accept only plain ids and only return Steam's image host", () => {
  assert.deepEqual(artIds("570,730,570,abc,-4,1e3, 9"), [570, 730]);
  assert.equal(artIds(Array.from({ length: 80 }, (_, i) => i + 1).join(",")).length, 25);
  assert.deepEqual(artIds(null), []);
  assert.match(artUrl([570]).href, /^https:\/\/api\.steampowered\.com\//);
  const item = (appid, format, file) => ({ appid, assets: { asset_url_format: format, main_capsule: file } });
  const art = parseArt(
    { response: { store_items: [
      item(570, "steam/apps/570/${FILENAME}?t=1", "capsule_616x353.jpg"),
      item(730, "https://evil.example/${FILENAME}", "x.jpg"),
      item(999, "steam/apps/999/${FILENAME}", "x.jpg"),
      { appid: 440 },
    ] } },
    [440, 570, 730],
  );
  assert.deepEqual(art, { 570: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/570/capsule_616x353.jpg?t=1" });
  assert.throws(() => parseArt({}, [570]));
});

test("the game list takes large artwork, and keeps the small when it cannot get it", async (t) => {
  const games = [{ id: 570, image: "https://cdn.steamstatic.com/small.jpg" }, { id: 730, image: "/games/local.jpg", hero: "/games/local-hero.jpg" }];
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    asked.push(url);
    return Response.json({ art: { 570: "https://large", 730: "https://wrong" } });
  });
  const [steam, local] = await withLargeArt(games, new AbortController().signal);
  assert.deepEqual(asked, ["/api/games/art?ids=570"]);
  assert.deepEqual([steam.image, steam.hero], ["https://large", "https://large"]);
  assert.equal(local, games[1]);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  assert.equal(await withLargeArt(games, new AbortController().signal), games);
});

test("every page of the shop opens inside the walk-in world, and only what cannot is let out", () => {
  const origin = "https://quest-mart.vercel.app";
  const kind = (href) => whereTo(href, origin).kind;
  for (const page of ["/marketplace?q=doom", "/listings/7", "/checkout/7", "/orders", "/sell", "/profile", "/forgot-password", "/resend-verification"]) assert.equal(kind(page), "page", page);
  assert.equal(whereTo("/marketplace?q=doom#top", origin).at, "/marketplace?q=doom#top");
  assert.equal(kind("/"), "world");
  assert.equal(kind("/walk?from=tslabs"), "world");
  assert.equal(kind("/hifi"), "world"); // its old address
  assert.equal(kind("/#discover"), "games");
  assert.equal(kind("/admin/users"), "staff");
  assert.equal(kind("/administrator"), "page");
  assert.equal(kind("https://store.steampowered.com/app/1"), "away");
  assert.equal(kind("https://quest-mart.vercel.app.example.com/sell"), "away");
  for (const other of ["/api/auth/me", "mailto:a@example.com", "javascript:alert(1)", "http://"]) assert.equal(kind(other), "other", other);
  assert.equal(readArrival("?page=%2Flistings%2F7%3Fa%3D1").page, "/listings/7?a=1");
  assert.equal(pageName("/listings/7?a=1"), "Listing");
  assert.equal(pageName("/orders"), "Your orders");
});

test("a page knows it is in the window only when the world opened it", () => {
  const run = (name, framed) => {
    const window = { name };
    const told = [];
    window.parent = framed ? { postMessage: (news, to) => told.push([news, to]) } : window;
    const location = { pathname: "/orders", search: "?a=1", hash: "", origin: "https://quest-mart.vercel.app" };
    const document = { documentElement: { dataset: { scheme: "light" } } };
    new Function("window", "document", "location", hallBootScript)(window, document, location);
    return { ...document.documentElement.dataset, told };
  };
  assert.deepEqual(run(WINDOW, true), { scheme: "dark", hall: "", told: [[{ hall: { at: "/orders?a=1" } }, "https://quest-mart.vercel.app"]] });
  assert.deepEqual(run(WINDOW, false), { scheme: "light", told: [] });
  assert.deepEqual(run("", true), { scheme: "light", told: [] });
});
