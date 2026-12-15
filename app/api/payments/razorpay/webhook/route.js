import { checkout } from '@/lib/checkout-server.mjs';
import { verifyWebhook } from '@/lib/payments.mjs';
import { ApiError, jsonResponse, errorResponse } from '@/lib/http.mjs';
export async function POST(request) {
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new ApiError(400, 'Missing event.');
    const chunks = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 65536) { await reader.cancel(); throw new ApiError(413, 'Event too large.'); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const raw = Buffer.concat(chunks);
    verifyWebhook(raw, request.headers.get('x-razorpay-signature'));
    let event;
    try { event = JSON.parse(raw.toString('utf8')); } catch { throw new ApiError(400, 'Invalid event.'); }
    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      const payment = event.payload?.payment?.entity;
      if (!payment?.id || !payment.order_id) throw new ApiError(400, 'Missing payment.');
      await checkout.webhook(payment);
    }
    return jsonResponse({ success: true });
  } catch (error) { return errorResponse(error); }
}
