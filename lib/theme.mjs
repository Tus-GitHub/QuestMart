// Colour scheme preference. Dark is QuestMart's original look and stays the default.
export const THEME_KEY = "questmart:theme:v1";
export const THEME_COLORS = { dark: "#0c0f13", light: "#f3f5f7" };

// Runs before first paint (inlined in <head>) so the saved scheme never flashes the other one.
export const themeBootScript = `(function(){try{var s=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});document.documentElement.dataset.scheme=s==="light"?"light":"dark"}catch(e){document.documentElement.dataset.scheme="dark"}})()`;

export function readScheme() {
  return document.documentElement.dataset.scheme === "light" ? "light" : "dark";
}

export function applyScheme(scheme) {
  const root = document.documentElement;
  root.dataset.scheme = scheme;
  try {
    localStorage.setItem(THEME_KEY, scheme);
  } catch {}
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", THEME_COLORS[scheme]));
}
