import { selectedListingGame } from "@/lib/listing-game.mjs";
import { query } from "@/lib/db.mjs";
import { marketplace } from "@/lib/marketplace-server.mjs";
import { requireUser } from "@/lib/auth.mjs";
import {
  assertSameOrigin,
  errorResponse,
  jsonResponse,
  readJson,
} from "@/lib/http.mjs";
export async function GET(_request, { params }) {
  try {
    return jsonResponse({
      success: true,
      listing: await marketplace.detail((await params).id),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
export async function PATCH(request, { params }) {
  try {
    assertSameOrigin(request);
    const user = await requireUser(request);
    const input = await readJson(request);
    const { rows: [existing] } = await query('SELECT title,steam_app_id FROM listings WHERE id=$1 AND seller_id=$2', [(await params).id, user._id]);
    const game = input.gameToken ? selectedListingGame(input.gameToken)
      : existing && existing.steam_app_id && input.title === existing.title
        ? { title: existing.title, steamAppId: existing.steam_app_id == null ? null : Number(existing.steam_app_id) }
        : selectedListingGame(null);
    return jsonResponse({
      success: true,
      listing: await marketplace.update(
        user._id,
        (await params).id,
        { ...input, ...game },
      ),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
export async function DELETE(request, { params }) {
  try {
    assertSameOrigin(request);
    const user = await requireUser(request);
    await marketplace.remove(user._id, (await params).id);
    return jsonResponse({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
