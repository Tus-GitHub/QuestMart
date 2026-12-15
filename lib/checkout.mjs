import { ApiError } from './http.mjs';
import { createMarketplace, validateId } from './marketplace.mjs';

export function createCheckout(db, payments) {
  async function captured(order, payment) {
    if (order.payment_provider !== 'razorpay' || order.payment_mode !== 'test' ||
        payment.order_id !== order.provider_order_id || payment.amount !== order.snapshot_price_paise ||
        payment.currency !== 'INR' || payment.status !== 'captured' || !/^pay_[a-zA-Z0-9]+$/.test(payment.id))
      throw new ApiError(409, 'Payment is not captured for this order yet. Retry verification shortly.');
    return db.withTransaction(async client => {
      await client.query('SELECT id FROM listings WHERE id=$1 FOR UPDATE', [order.listing_id]);
      const { rows: [current] } = await client.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [order.id]);
      if (current.payment_status === 'paid' && current.provider_payment_id === payment.id) return current;
      if (current.status !== 'pending') throw new ApiError(409, 'This order needs payment review.');
      const { rows: [updated] } = await client.query("UPDATE orders SET status='confirmed',payment_status='paid',provider_payment_id=$2,paid_at=now() WHERE id=$1 RETURNING *", [order.id, payment.id]);
      await client.query("UPDATE listings SET status='sold' WHERE id=$1", [order.listing_id]);
      return updated;
    });
  }
  return {
    async start(userId, input) {
      const key = payments.paymentKey(); // Fail before collecting/reserving inventory without test credentials.
      const listingId = validateId(input.listingId);
      const order = await db.withTransaction(async client => {
        await client.query('SELECT id FROM listings WHERE id=$1 FOR UPDATE', [listingId]);
        const { rows: [pending] } = await client.query("SELECT * FROM orders WHERE listing_id=$1 AND buyer_id=$2 AND status='pending' AND payment_provider='razorpay'", [listingId, userId]);
        let current = pending;
        if (!current) {
          const market = createMarketplace({ query: (...args) => client.query(...args), withTransaction: fn => fn(client) });
          current = await market.checkout(userId, input);
          if (current.status !== 'pending') throw new ApiError(409, 'This checkout attempt is closed. Start again.');
        }
        if (!current.provider_order_id) {
          const remote = await payments.createPaymentOrder(current);
          if (!/^order_[a-zA-Z0-9]+$/.test(remote.id) || remote.amount !== current.snapshot_price_paise || remote.currency !== 'INR')
            throw new ApiError(502, 'Unexpected payment provider response.');
          const result = await client.query("UPDATE orders SET payment_provider='razorpay',provider_order_id=$2 WHERE id=$1 RETURNING *", [current.id, remote.id]);
          current = result.rows[0];
        }
        return current;
      });
      return { order, key };
    },
    async confirm(userId, id, input) {
      const order = await createMarketplace(db).order(userId, id);
      if (order.buyer_id !== userId) throw new ApiError(403, 'Only the buyer can verify payment.');
      if (!order.provider_order_id || order.payment_provider !== 'razorpay') throw new ApiError(409, 'No Razorpay order exists.');
      const payment = input.paymentId
        ? await payments.verifyPayment(order, input)
        : await payments.findCapturedPayment(order);
      return captured(order, payment);
    },
    async webhook(payment) {
      const { rows: [order] } = await db.query("SELECT * FROM orders WHERE provider_order_id=$1 AND payment_provider='razorpay'", [payment.order_id]);
      if (!order) throw new ApiError(409, 'Order not ready; retry webhook.');
      // Fetch using this deployment's test credentials, even after authenticating the webhook.
      return captured(order, await payments.fetchPayment(payment.id));
    },
  };
}
