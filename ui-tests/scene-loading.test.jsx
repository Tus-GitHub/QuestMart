import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, test, expect, vi } from "vitest";
import CinematicWorlds from "../app/components/CinematicWorlds";
import ShowroomCanvas from "../app/components/ShowroomCanvas";

const mocks = vi.hoisted(() => ({
  worldGate: Promise.withResolvers(),
  showroomGate: Promise.withResolvers(),
  createWorldScene: vi.fn(),
  createShowroom: vi.fn(),
  motionDisabled: false,
}));
vi.mock("../lib/journey-scene.mjs", async () => {
  await mocks.worldGate.promise;
  return { createWorldScene: mocks.createWorldScene };
});
vi.mock("../lib/showroom-scene.mjs", async () => {
  await mocks.showroomGate.promise;
  return { createShowroom: mocks.createShowroom };
});
vi.mock("../app/components/UIProvider", () => ({ useUI: () => ({ motionDisabled: mocks.motionDisabled }) }));

let host, root, observers, controller, progress, games, images;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  observers = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  // The world scene waits for an idle moment after page load; run idle work immediately here.
  vi.stubGlobal("requestIdleCallback", (callback) => { callback(); return 1; });
  vi.stubGlobal("cancelIdleCallback", () => {});
  mocks.motionDisabled = false;
  mocks.createWorldScene.mockReset().mockImplementation((element, items, options) => {
    options.onReady();
    return { setProgress: vi.fn(), setPaused: vi.fn(), dispose: vi.fn() };
  });
  mocks.createShowroom.mockReset().mockImplementation((element, options) => {
    options.onReady();
    return { setPaused: vi.fn(), dispose: vi.fn() };
  });
  controller = { current: null };
  progress = { current: 0.5 };
  games = [];
  images = [];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function visible(value = true) {
  await act(async () => {
    observers.at(-1).callback([{ isIntersecting: value }]);
    await vi.dynamicImportSettled();
  });
}
function world(paused = false) {
  return <CinematicWorlds games={games} paused={paused} controller={controller} progress={progress} />;
}
function showroom(covered = false) {
  return <ShowroomCanvas mode="case" images={images} title="Game" controller={controller} covered={covered} />;
}

test("world import finishing while paused defers creation and can resume", async () => {
  await act(async () => root.render(world()));
  act(() => observers[0].callback([{ isIntersecting: true }]));
  await act(async () => root.render(world(true)));
  await act(async () => { mocks.worldGate.resolve(); await vi.dynamicImportSettled(); });
  expect(mocks.createWorldScene).not.toHaveBeenCalled();
  await act(async () => { root.render(world()); await vi.dynamicImportSettled(); });
  expect(mocks.createWorldScene).toHaveBeenCalledTimes(1);
  expect(host.firstChild.dataset.ready).toBe("true");
});

test("world waits for the page load event before importing the 3D module", async () => {
  const readyState = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  try {
    await act(async () => root.render(world()));
    await visible();
    mocks.worldGate.resolve();
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(mocks.createWorldScene).not.toHaveBeenCalled();
    await act(async () => {
      window.dispatchEvent(new Event("load"));
      await vi.dynamicImportSettled();
    });
    expect(mocks.createWorldScene).toHaveBeenCalledTimes(1);
  } finally {
    readyState.mockRestore();
  }
});

test("world creation failure releases the loading guard for the next visible event", async () => {
  mocks.createWorldScene.mockImplementationOnce(() => { throw new Error("WebGL temporarily unavailable"); });
  await act(async () => root.render(world()));
  await visible();
  expect(host.firstChild.dataset.ready).toBe("false");
  await visible(false);
  await visible();
  expect(mocks.createWorldScene).toHaveBeenCalledTimes(2);
  expect(host.firstChild.dataset.ready).toBe("true");
});

test("showroom import finishing while covered defers creation and can resume", async () => {
  await act(async () => root.render(showroom()));
  act(() => observers[0].callback([{ isIntersecting: true }]));
  await act(async () => root.render(showroom(true)));
  await act(async () => { mocks.showroomGate.resolve(); await vi.dynamicImportSettled(); });
  expect(mocks.createShowroom).not.toHaveBeenCalled();
  await act(async () => { root.render(showroom()); await vi.dynamicImportSettled(); });
  expect(mocks.createShowroom).toHaveBeenCalledTimes(1);
  expect(host.firstChild.dataset.ready).toBe("true");
});

test("showroom creation failure can retry and replacement content resets readiness", async () => {
  mocks.createShowroom.mockImplementationOnce(() => { throw new Error("WebGL temporarily unavailable"); });
  await act(async () => root.render(showroom()));
  await visible();
  await visible(false);
  await visible();
  expect(mocks.createShowroom).toHaveBeenCalledTimes(2);
  expect(host.firstChild.dataset.ready).toBe("true");
  const previous = controller.current;
  images = [{ src: "new-photo.jpg" }];
  await act(async () => root.render(showroom()));
  expect(previous.dispose).toHaveBeenCalledTimes(1);
  expect(host.firstChild.dataset.ready).toBe("false");
});

test("unmount prevents pending imports from creating a scene", async () => {
  await act(async () => root.render(world()));
  await act(async () => {
    observers[0].callback([{ isIntersecting: true }]);
    root.render(null);
  });
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(mocks.createWorldScene).not.toHaveBeenCalled();
  expect(controller.current).toBeNull();
});

test.each([
  ["world", world, mocks.createWorldScene],
  ["showroom", showroom, mocks.createShowroom],
])("%s skips offscreen import completion and avoids duplicate loads", async (name, component, create) => {
  await act(async () => root.render(component()));
  await act(async () => {
    observers[0].callback([{ isIntersecting: true }]);
    observers[0].callback([{ isIntersecting: true }]);
    observers[0].callback([{ isIntersecting: false }]);
    await vi.dynamicImportSettled();
  });
  expect(create).not.toHaveBeenCalled();
  await act(async () => {
    observers[0].callback([{ isIntersecting: true }]);
    observers[0].callback([{ isIntersecting: true }]);
    await vi.dynamicImportSettled();
  });
  expect(create).toHaveBeenCalledTimes(1);
});
