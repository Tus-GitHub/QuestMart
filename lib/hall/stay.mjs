// Keeps a visitor of the walk-in world inside it. The shop's own pages open in a window over the world
// (app/walk/PageWindow.jsx), and these rules say where each address belongs.
import { HALL_PATH } from "./plan.mjs";

/** The name of that window. A page finds out from it that it is inside the world. */
export const WINDOW = "questmart-hall";

/**
 * page: opens in the window. world: closes it, as the world is the front page here. games: the same, in
 * front of the great wall. staff: the admin screens, which have the whole tab. away: another site.
 * other: a file, a phone number and so on, left to the browser.
 */
export function whereTo(href, origin) {
  let url;
  try {
    url = new URL(href, origin);
  } catch {
    return { kind: "other", at: "" };
  }
  if (!/^https?:$/.test(url.protocol)) return { kind: "other", at: "" };
  if (url.origin !== origin) return { kind: "away", at: url.href };
  const { pathname, search, hash } = url;
  const at = pathname + search + hash;
  if (pathname === "/") return { kind: hash === "#discover" ? "games" : "world", at };
  // /hifi is its old address (next.config.mjs).
  if (pathname === HALL_PATH || pathname === "/hifi") return { kind: "world", at };
  if (/^\/admin(\/|$)/.test(pathname)) return { kind: "staff", at };
  if (/^\/(api|_next)(\/|$)/.test(pathname)) return { kind: "other", at };
  return { kind: "page", at };
}

export const inWindow = () => typeof window !== "undefined" && window.name === WINDOW && window.parent !== window;

/** Tells the world which page its window is on ({ at, title }), or that it should close ({ close: true }). */
export function tellWorld(news) {
  window.parent.postMessage({ hall: news }, window.location.origin);
}

/** An ordinary press, not one that asks for a new tab. */
export const plainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

const NAMES = {
  "/marketplace": "Player market",
  "/sell": "Sell a game",
  "/orders": "Your orders",
  "/profile": "Your account",
  "/forgot-password": "Forgotten password",
  "/reset-password": "New password",
  "/resend-verification": "Verification email",
  "/verify-email": "Verify your email",
};
/** What the window is called. The pages themselves all carry the name of the shop. */
export function pageName(at) {
  const path = at.split(/[?#]/)[0];
  return NAMES[path] ?? (path.startsWith("/listings/") ? "Listing" : path.startsWith("/checkout/") ? "Checkout" : "QuestMart");
}

// Runs before first paint (inlined in <head>), so the site's header never flashes in the window, and the
// world hears at once of a page that does not belong there. It is always dark, and so are its pages.
export const hallBootScript = `(function(){try{if(window.parent!==window&&window.name===${JSON.stringify(WINDOW)}){var d=document.documentElement.dataset;d.hall="";d.scheme="dark";window.parent.postMessage({hall:{at:location.pathname+location.search+location.hash}},location.origin)}}catch(e){}})()`;
