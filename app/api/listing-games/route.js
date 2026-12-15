import { listingCover } from "@/lib/listing-cover.mjs";
import { catalogQuery, storeSearchUrl, parseStoreCatalog, editorialFallback } from '@/lib/store-catalog.mjs';
import { signListingGame } from '@/lib/listing-game.mjs';
import { requireUser } from '@/lib/auth.mjs';
import { errorResponse, jsonResponse } from '@/lib/http.mjs';
export async function GET(request) {
  try {
    await requireUser(request);
    const query = catalogQuery(new URL(request.url).searchParams);
    query.page = 1;
    if (query.search.length < 2) return jsonResponse({success:true, results:[]});
    let data;
    try {
      const response = await fetch(storeSearchUrl(query), {signal:AbortSignal.timeout(8000), next:{revalidate:1800}});
      if (!response.ok) throw new Error();
      data = parseStoreCatalog(await response.json(), query);
    } catch { data = editorialFallback(query); }
    return jsonResponse({success:true, fallback:Boolean(data.fallback), results:data.results.filter(game => game.name.length <= 120).slice(0,12).map(game => ({id:game.id,name:game.name,cover:listingCover(game.id),token:signListingGame(game)}))});
  } catch(error) { return errorResponse(error); }
}
