// Behaviour behind app/quest-motion.css. Framework-free: QuestMotion.jsx mounts it once and it works
// through event delegation and one MutationObserver, so it survives catalogue updates and route
// changes without touching React state. Every effect is decoration: if any of it is skipped, the page
// still works and looks complete.

export const OPENING_KEY = "questmart:opening:v1";
const MOTION_KEY = "questmart:motion-paused:v1";
const EASE_OUT = "cubic-bezier(0.2, 0.9, 0.25, 1)";
const SPARKS = ["↗", "△", "○", "×", "□", "+", "↗", "○"];

// Runs before first paint (inlined in <head>). The opening plays once per browser session, only on a
// plain visit to the home page, and never when the player has turned motion off.
export const openingBootScript = `(function(){try{if(location.pathname==="/"&&!location.hash&&!sessionStorage.getItem(${JSON.stringify(
  OPENING_KEY,
)})&&localStorage.getItem(${JSON.stringify(
  MOTION_KEY,
)})!=="true"&&!matchMedia("(prefers-reduced-motion: reduce)").matches){sessionStorage.setItem(${JSON.stringify(
  OPENING_KEY,
)},"1");document.documentElement.dataset.opening="play"}}catch(e){}})()`;

// Position of each sticker thrown out by a save, evenly spread around a circle.
export function sparkOffsets(count, radius) {
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 - Math.PI / 4;
    return {
      x: Math.round(Math.cos(angle) * radius),
      y: Math.round(Math.sin(angle) * radius),
    };
  });
}

// Which cards slide from an old slot and which are dealt in new. Only cards on screen are animated.
export function planDeal(cards, before, viewportHeight) {
  return cards
    .filter(({ rect }) => rect.bottom > 0 && rect.top < viewportHeight)
    .map(({ element, rect }, order) => ({
      element,
      rect,
      order,
      from: before.get(element) || null,
    }));
}

export function mountQuestMotion(doc = document) {
  const view = doc.defaultView;
  const root = doc.documentElement;
  const reduced = view.matchMedia("(prefers-reduced-motion: reduce)");
  const enabled = () => root.dataset.motion !== "off" && !reduced.matches;
  const canAnimate = typeof view.Element.prototype.animate === "function";
  const cleanups = [];
  const temporary = new Set();
  let frame = 0;

  const openingTimer = view.setTimeout(() => root.removeAttribute("data-opening"), 1800);
  cleanups.push(() => view.clearTimeout(openingTimer));

  function addTemporary(element) {
    temporary.add(element);
    doc.body.append(element);
    return () => {
      temporary.delete(element);
      element.remove();
    };
  }

  // ---- Platform buttons: one span per symbol so they can be pressed in order.
  const stripObserver =
    "IntersectionObserver" in view
      ? new view.IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              entry.target.classList.add("qm-play");
              stripObserver.unobserve(entry.target);
            }
          },
          { threshold: 0.7 },
        )
      : null;

  function preparePlatforms() {
    doc.querySelectorAll(".platform-strip:not([data-keys])").forEach((strip) => {
      strip.dataset.keys = "";
      let key = 0;
      strip.querySelectorAll(".platform-glyph").forEach((glyph) => {
        if (glyph.childElementCount) return;
        const symbols = [...glyph.textContent];
        glyph.replaceChildren(
          ...symbols.map((symbol) => {
            const span = doc.createElement("span");
            span.className = "qm-key";
            span.textContent = symbol;
            span.style.setProperty("--key", key++);
            return span;
          }),
        );
      });
      stripObserver?.observe(strip);
    });
  }

  // ---- Genre pill: follows the active tab.
  const sizes = "ResizeObserver" in view ? new view.ResizeObserver(() => requestSync()) : null;
  const watched = new WeakSet();

  function syncPills() {
    doc.querySelectorAll(".genre-tabs").forEach((tabs) => {
      if (sizes && !watched.has(tabs)) {
        watched.add(tabs);
        sizes.observe(tabs);
      }
      const active = tabs.querySelector("button.active");
      if (!active?.offsetWidth) {
        delete tabs.dataset.pill;
        return;
      }
      const values = {
        "--pill-x": `${active.offsetLeft}px`,
        "--pill-y": `${active.offsetTop}px`,
        "--pill-w": `${active.offsetWidth}px`,
        "--pill-h": `${active.offsetHeight}px`,
      };
      for (const [name, value] of Object.entries(values))
        if (tabs.style.getPropertyValue(name) !== value) tabs.style.setProperty(name, value);
      if (!("pill" in tabs.dataset)) {
        // offsetLeft must be relative to the tab row itself, which data-pill makes positioned.
        tabs.dataset.pill = "";
        requestSync();
      }
    });
  }

  // ---- Quest line: the arrow that walks the three steps.
  function prepareSteps() {
    doc.querySelectorAll(".how-section .steps-grid:not([data-quest])").forEach((grid) => {
      grid.dataset.quest = "";
      const token = doc.createElement("span");
      token.className = "qm-token";
      token.setAttribute("aria-hidden", "true");
      const face = doc.createElement("i");
      face.textContent = "↗";
      token.append(face);
      grid.append(token);
    });
  }

  function sync() {
    frame = 0;
    preparePlatforms();
    prepareSteps();
    syncPills();
  }
  function requestSync() {
    if (!frame) frame = view.requestAnimationFrame(sync);
  }

  // ---- Catalogue: remember where cards were, then slide the kept ones and deal the new ones.
  let positions = new Map(),
    dealFrom = null;
  const relative = (element, grid) => {
    const card = element.getBoundingClientRect(),
      box = grid.getBoundingClientRect();
    return { x: card.left - box.left, y: card.top - box.top };
  };
  function remember(source) {
    const grid = doc.querySelector("#discover .game-grid");
    if (!grid || !enabled()) return;
    positions = new Map([...grid.children].map((card) => [card, relative(card, grid)]));
    dealFrom = source?.getBoundingClientRect() || null;
  }
  function deal(grid) {
    if (!canAnimate || !enabled() || !positions.size) return;
    const cards = [...grid.children]
      .filter((element) => element.classList.contains("game-card"))
      .map((element) => ({ element, rect: element.getBoundingClientRect() }));
    const plan = planDeal(cards, positions, view.innerHeight);
    for (const { element, rect, order, from } of plan) {
      if (from) {
        const now = relative(element, grid);
        const x = from.x - now.x,
          y = from.y - now.y;
        if (x || y)
          element.animate([{ translate: `${x}px ${y}px` }, { translate: "0 0" }], {
            duration: 620,
            easing: EASE_OUT,
          });
        continue;
      }
      const x = dealFrom ? dealFrom.left + dealFrom.width / 2 - rect.left - rect.width / 2 : 260;
      const y = dealFrom ? dealFrom.top - rect.top : 0;
      element.animate(
        [
          {
            opacity: 0,
            translate: `${x}px ${y}px`,
            scale: 0.34,
            transform: "perspective(950px) rotateX(0deg) rotateY(-150deg) translateY(0px)",
          },
          { opacity: 1, offset: 0.35 },
          {
            opacity: 1,
            translate: "0 0",
            scale: 1,
            transform: "perspective(950px) rotateX(0deg) rotateY(0deg) translateY(0px)",
          },
        ],
        { duration: 680, delay: order * 45, easing: EASE_OUT, fill: "backwards" },
      );
    }
    positions = new Map();
  }

  // ---- Saving: the cover arcs into the saved button, which throws a ring of symbols.
  function burst(x, y) {
    const spots = sparkOffsets(SPARKS.length, 46);
    SPARKS.forEach((symbol, index) => {
      const spark = doc.createElement("span");
      spark.className = "qm-spark";
      spark.setAttribute("aria-hidden", "true");
      spark.textContent = symbol;
      const remove = addTemporary(spark);
      const start = `translate(${x - 6}px, ${y - 8}px)`;
      const animation = spark.animate(
        [
          { opacity: 1, transform: `${start} scale(0.3)` },
          { opacity: 1, offset: 0.55 },
          {
            opacity: 0,
            transform: `${start} translate(${spots[index].x}px, ${spots[index].y}px) rotate(120deg) scale(1.1)`,
          },
        ],
        { duration: 640, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" },
      );
      animation.onfinish = animation.oncancel = remove;
    });
  }
  function onScreen(box) {
    return box.width && box.bottom > 0 && box.top < view.innerHeight;
  }
  function saveEffect(button) {
    const heart = button.getBoundingClientRect();
    const image = button.closest(".game-card")?.querySelector(".game-card-image img");
    const target = doc.querySelector(".library-tools .icon-button");
    const goal = target?.getBoundingClientRect();
    if (!image || !goal || !onScreen(goal)) {
      burst(heart.left + heart.width / 2, heart.top + heart.height / 2);
      return;
    }
    const box = image.getBoundingClientRect();
    const loot = doc.createElement("div");
    loot.className = "qm-loot";
    loot.setAttribute("aria-hidden", "true");
    loot.style.width = `${box.width}px`;
    loot.style.height = `${box.height}px`;
    const lift = doc.createElement("span");
    const picture = doc.createElement("img");
    picture.src = image.currentSrc || image.src;
    picture.alt = "";
    lift.append(picture);
    loot.append(lift);
    const remove = addTemporary(loot);
    const x = goal.left + goal.width / 2 - box.width / 2,
      y = goal.top + goal.height / 2 - box.height / 2;
    const duration = 760;
    // Two elements, two easings: sideways steadily, upward with a throw, so the path is an arc.
    lift.animate(
      [
        { transform: "translateY(0) scale(1) rotate(0deg)" },
        { transform: "translateY(-46px) scale(0.62) rotate(-7deg)", offset: 0.4 },
        { transform: "translateY(0) scale(0.07) rotate(14deg)" },
      ],
      { duration, easing: "ease-in-out", fill: "forwards" },
    );
    const flight = loot.animate(
      [
        { transform: `translate(${box.left}px, ${box.top}px)` },
        { transform: `translate(${x}px, ${y}px)` },
      ],
      { duration, easing: "cubic-bezier(0.5, 0, 0.6, 1)", fill: "forwards" },
    );
    flight.oncancel = remove;
    flight.onfinish = () => {
      remove();
      const landed = target.getBoundingClientRect();
      burst(landed.left + landed.width / 2, landed.top + landed.height / 2);
      target.animate([{ scale: 1 }, { scale: 1.35 }, { scale: 0.92 }, { scale: 1 }], {
        duration: 420,
        easing: "ease-out",
      });
    };
  }

  // Capture phase: read the state React is about to change.
  function onClick(event) {
    if (!enabled()) return;
    const target = event.target.closest?.("button");
    if (!target) return;
    if (target.matches(".save-game")) {
      if (canAnimate && target.getAttribute("aria-pressed") === "false") saveEffect(target);
    } else if (
      target.matches("#discover .genre-tabs button, #discover .library-tools .icon-button, #discover .catalog-pagination button")
    ) {
      remember(target);
    }
  }
  function onInput(event) {
    if (event.target.matches?.("#discover .search-field input"))
      remember(event.target.closest(".search-field"));
  }
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("input", onInput, true);

  const mutations = new view.MutationObserver((records) => {
    let grid = null;
    for (const record of records) {
      if (record.type === "childList" && record.target.matches?.("#discover .game-grid"))
        grid = record.target;
    }
    if (grid) deal(grid);
    if (records.some((record) => record.type === "childList" || record.target.matches?.(".genre-tabs button")))
      requestSync();
  });
  mutations.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-pressed"],
  });
  sync();

  return () => {
    cleanups.forEach((cleanup) => cleanup());
    view.cancelAnimationFrame(frame);
    mutations.disconnect();
    stripObserver?.disconnect();
    sizes?.disconnect();
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("input", onInput, true);
    temporary.forEach((element) => element.remove());
    temporary.clear();
    doc.querySelectorAll(".steps-grid[data-quest]").forEach((grid) => {
      delete grid.dataset.quest;
      grid.querySelector(":scope > .qm-token")?.remove();
    });
    doc.querySelectorAll(".genre-tabs[data-pill]").forEach((tabs) => delete tabs.dataset.pill);
  };
}
