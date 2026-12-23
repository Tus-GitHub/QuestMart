// Decides when the 3D journey (lib/quest-scene.mjs) may run, loads it separately, and falls back to the
// CSS motion in app/quest-motion.css whenever it may not. Framework-free: QuestScene.jsx passes the
// import, so three.js stays out of the main bundle.

// The scene needs room to pin the vault, a device that is not saving data, and a little memory.
export function questAllowed({ motion, reduced, saveData, memory, height, needed }) {
  return motion !== "off" && !reduced && !saveData && !(memory < 3) && height >= needed;
}

export function mountQuestStage({ load, doc = document, options = {} }) {
  const view = doc.defaultView,
    root = doc.documentElement,
    vault = doc.querySelector(".game-vault"),
    stage = doc.querySelector(".vault-stage"),
    header = doc.querySelector(".site-header");
  if (!vault || !stage) return () => {};
  const reduced = view.matchMedia("(prefers-reduced-motion: reduce)");
  let scene = null,
    loading = false,
    prepared = false,
    running = false,
    failed = false,
    disposed = false,
    timer = 0;

  const allowed = () =>
    !failed &&
    !disposed &&
    questAllowed({
      motion: root.dataset.motion,
      reduced: reduced.matches && !options.ignoreReduced,
      saveData: view.navigator.connection?.saveData,
      memory: view.navigator.deviceMemory,
      height: view.innerHeight,
      needed: stage.offsetHeight + (header?.offsetHeight || 0) + 16,
    });
  const vaultOnScreen = () => {
    const box = vault.getBoundingClientRect();
    return box.top < view.innerHeight && box.bottom > 0;
  };

  // Pinning makes the page longer. Whatever the visitor is looking at must not move when it starts or
  // stops, so the same element is measured before and after and the difference is scrolled away.
  function keepPlace(change) {
    const box = vault.getBoundingClientRect();
    const anchor = box.bottom <= 0 ? vault.nextElementSibling : box.top < view.innerHeight ? stage : null;
    const before = anchor?.getBoundingClientRect().top;
    root.style.overflowAnchor = "none";
    change();
    const moved = anchor ? anchor.getBoundingClientRect().top - before : 0;
    if (Math.abs(moved) > 1) view.scrollBy({ top: moved, behavior: "instant" });
    view.requestAnimationFrame(() => root.style.removeProperty("overflow-anchor"));
  }

  function stop() {
    if (!scene) return;
    const ending = scene,
      visible = running;
    scene = null;
    prepared = running = false;
    if (!visible) return ending.dispose();
    keepPlace(() => {
      delete root.dataset.quest;
      ending.dispose();
    });
  }
  function giveUp() {
    failed = true;
    stop();
  }
  // Preparing (download, compile, upload) leaves the page alone. Taking over waits until the vault is
  // off screen, so nothing changes in front of the visitor.
  function takeOver() {
    if (running || !scene || !allowed() || vaultOnScreen()) return;
    running = true;
    keepPlace(() => {
      root.dataset.quest = "3d";
      scene.begin();
    });
  }
  async function start() {
    if (prepared) takeOver();
    if (scene || loading || !allowed()) return;
    loading = true;
    try {
      const { createQuestScene } = await load();
      if (!allowed()) return;
      const fresh = (scene = createQuestScene(doc, { ...options, onUnavailable: giveUp }));
      await fresh.ready;
      if (scene !== fresh) return;
      prepared = true;
      takeOver();
    } catch (error) {
      giveUp();
      options.onError?.(error);
    } finally {
      loading = false;
    }
  }
  function check() {
    if (allowed()) start();
    else stop();
  }

  // The page and the hero's own scene come first: ours waits for the first scroll or a quiet moment.
  function ready() {
    view.addEventListener("scroll", start, { passive: true });
    timer = view.setTimeout(start, 2500);
  }
  if (doc.readyState === "complete") ready();
  else view.addEventListener("load", ready, { once: true });
  const motion = new view.MutationObserver(check);
  motion.observe(root, { attributes: true, attributeFilter: ["data-motion"] });
  reduced.addEventListener("change", check);
  view.addEventListener("resize", check);

  return () => {
    disposed = true;
    view.clearTimeout(timer);
    motion.disconnect();
    reduced.removeEventListener("change", check);
    view.removeEventListener("resize", check);
    view.removeEventListener("load", ready);
    view.removeEventListener("scroll", start);
    delete root.dataset.quest;
    scene?.dispose();
    scene = null;
  };
}
