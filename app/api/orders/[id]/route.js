import { checkout } from '@/lib/checkout-server.mjs';
import { rateLimit } from '@/lib/rate-limit.mjs';
import { marketplace } from "@/lib/marketplace-server.mjs";
import { requireUser } from "@/lib/auth.mjs";
import { assertSameOrigin, readJson, errorResponse, jsonResponse } from "@/lib/http.mjs";
export async function GET(request, { params }) {
  try {
    const user = await requireUser(request);
    return jsonResponse({
      success: true,
      order: await marketplace.order(user._id, (await params).id),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request, { params }) {
  try {
    assertSameOrigin(request);
    const user = await requireUser(request);
    await rateLimit(request, 'payment-confirm', 30, user._id);
    const order = await checkout.confirm(user._id, (await params).id, await readJson(request));
    return jsonResponse({ success: true, order });
  } catch (error) { return errorResponse(error); }
}
