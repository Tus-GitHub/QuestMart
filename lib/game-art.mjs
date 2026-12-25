// Larger artwork for games in the Steam catalog. Search results only carry a 231-pixel picture, and
// the big ones live at addresses that cannot be guessed, so they are looked up 25 games at a time.
export const ART_LIMIT = 25;
const HOST = "https://shared.akamai.steamstatic.com/store_item_assets/";

/**
 * For the browser: swaps the small search pictures for large ones, which a phone screen needs. The
 * small ones stay if the lookup is slow or fails, and when the visitor is saving data.
 */
export async function withLargeArt(games, signal) {
  const ids = games.filter((game) => game.image?.startsWith("https:")).map((game) => game.id);
  if (!ids.length || globalThis.navigator?.connection?.saveData) return games;
  try {
    const wait = AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(2500)]) : signal;
    const response = await fetch(`/api/games/art?ids=${ids.join(",")}`, { signal: wait });
    const { art } = await response.json();
    return games.map((game) => (ids.includes(game.id) && art?.[game.id] ? { ...game, image: art[game.id], hero: art[game.id] } : game));
  } catch {
    return games;
  }
}

export function artIds(value) {
  const ids = String(value || "")
    .split(",")
    .map((part) => (/^\d{1,10}$/.test(part) ? Number(part) : 0))
    .filter((id) => id > 0);
  return [...new Set(ids)].slice(0, ART_LIMIT).sort((a, b) => a - b);
}
export function artUrl(ids) {
  const url = new URL("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/");
  url.searchParams.set(
    "input_json",
    JSON.stringify({
      ids: ids.map((appid) => ({ appid })),
      context: { language: "english", country_code: "IN" },
      data_request: { include_assets: true },
    }),
  );
  return url;
}
export function parseArt(payload, ids) {
  const items = payload?.response?.store_items;
  if (!Array.isArray(items)) throw new Error("Invalid artwork response");
  const art = {};
  for (const item of items) {
    const file = item?.assets?.main_capsule || item?.assets?.header;
    const format = item?.assets?.asset_url_format;
    if (!ids.includes(item?.appid) || typeof file !== "string" || typeof format !== "string") continue;
    const url = new URL(format.replace("${FILENAME}", file), HOST);
    // Whatever upstream says, only ever hand out artwork from Steam's own image host.
    if (url.href.startsWith(HOST)) art[item.appid] = url.href;
  }
  return art;
}
