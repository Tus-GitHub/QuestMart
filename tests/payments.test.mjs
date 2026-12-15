import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { paymentKey, verifyPayment, verifyWebhook } from '../lib/payments.mjs';
test('test-only credentials and tampered signatures fail closed', async () => {
  const previous = { ...process.env };
  try {
    process.env.RAZORPAY_KEY_ID = 'rzp_live_example'; process.env.RAZORPAY_KEY_SECRET = 'secret';
    assert.throws(paymentKey,/configured/);
    process.env.RAZORPAY_KEY_ID = 'rzp_test_example';
    await assert.rejects(verifyPayment({ provider_order_id:'order_test' }, {paymentId:'pay_test', signature:'0'.repeat(64)}), /signature/);
    process.env.RAZORPAY_WEBHOOK_SECRET = 'webhook-secret';
    const raw = Buffer.from('{"event":"payment.captured"}');
    const signature = createHmac('sha256','webhook-secret').update(raw).digest('hex');
    verifyWebhook(raw,signature);
    assert.throws(() => verifyWebhook(Buffer.from('{}'),signature),/signature/);
    assert.throws(() => verifyWebhook(raw,'invalid'),/signature/);
  } finally { for (const key of ['RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET']) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; } }
});
