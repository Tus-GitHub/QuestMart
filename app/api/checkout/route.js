import { checkout } from '@/lib/checkout-server.mjs';
import { requireUser } from '@/lib/auth.mjs';
import { rateLimit } from '@/lib/rate-limit.mjs';
import { assertSameOrigin, readJson, jsonResponse, errorResponse } from '@/lib/http.mjs';
export async function POST(request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser(request);
    await rateLimit(request, 'checkout', 20, user._id);
    return jsonResponse({ success: true, ...await checkout.start(user._id, await readJson(request)) });
  } catch (error) { return errorResponse(error); }
}
