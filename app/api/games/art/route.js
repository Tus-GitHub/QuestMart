import { artIds, artUrl, parseArt } from "@/lib/game-art.mjs";

/** Large artwork by Steam id, for the walk-in hall. Missing artwork is not an error: small pictures remain. */
export async function GET(request) {
  const ids = artIds(new URL(request.url).searchParams.get("ids"));
  if (!ids.length) return Response.json({ art: {} }, { status: 400 });
  try {
    const response = await fetch(artUrl(ids), {
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 86400 },
    });
    if (!response.ok) throw new Error("Store unavailable");
    return Response.json(
      { art: parseArt(await response.json(), ids) },
      { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400" } },
    );
  } catch {
    return Response.json({ art: {} }, { headers: { "Cache-Control": "no-store" } });
  }
}
