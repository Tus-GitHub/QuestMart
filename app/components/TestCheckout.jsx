"use client";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client-api.mjs';
import { checkoutBusy, checkoutTransition, initialCheckoutState } from '@/lib/checkout-state.mjs';
let sdk;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!sdk) sdk = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let settled = false;
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    const cleanup = () => {
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      sdk = null;
      script.remove();
      reject(new Error('Payment window could not load. Please retry.'));
    };
    const timer = setTimeout(fail, 15000);
    script.onload = () => {
      if (!window.Razorpay) return fail();
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    script.onerror = fail;
    document.body.appendChild(script);
  });
  return sdk;
}
export default function TestCheckout({ listingId, user, unavailable, openAuth }) {
  return <CheckoutFlow key={`${listingId}:${user?._id || 'guest'}`} listingId={listingId} user={user} unavailable={unavailable} openAuth={openAuth} />;
}

function CheckoutFlow({ listingId, user, unavailable, openAuth }) {
  const [state, setState] = useState(initialCheckoutState);
  const current = useRef(state);
  const mounted = useRef(true);
  const paymentWindow = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      paymentWindow.current?.close();
    };
  }, []);
  // Update the ref synchronously so callbacks in the same tick cannot start
  // overlapping requests before React commits the next render.
  function send(event) {
    if (!mounted.current) return false;
    const next = checkoutTransition(current.current, event);
    if (next === current.current) return false;
    current.current = next;
    setState(next);
    return true;
  }
  async function verify(id, input = {}, attempt = current.current.attempt) {
    if (!send({ type: 'VERIFY', orderId: id, attempt })) return;
    try {
      const data = await api('/api/orders/' + id, { method: 'POST', body: JSON.stringify(input) });
      if (data.order?.id !== id || data.order.payment_status !== 'paid') throw new Error('Payment is not captured yet.');
      send({ type: 'VERIFIED', order: data.order, attempt });
    } catch (error) {
      send({ type: 'ERROR', message: error.message + ' Use Check payment status to retry.', attempt });
    }
  }
  async function pay(event) {
    event.preventDefault();
    if (!user) return openAuth();
    if (unavailable || checkoutBusy(current.current.phase) || current.current.phase === 'paid') return;
    const shipping = Object.fromEntries(new FormData(event.currentTarget));
    const checkoutKey = current.current.checkoutKey || crypto.randomUUID();
    if (!send({ type: 'START', checkoutKey })) return;
    const attempt = current.current.attempt;
    try {
      await loadCheckout();
      if (!send({ type: 'SDK_READY', attempt })) return;
      const data = await api('/api/checkout', { method: 'POST', body: JSON.stringify({ listingId, checkoutKey, shipping }) });
      if (!send({ type: 'ORDER_READY', order: data.order, attempt })) return;
      const payment = new window.Razorpay({
        key: data.key, order_id: data.order.provider_order_id,
        amount: data.order.snapshot_price_paise, currency: 'INR',
        name: 'QuestMart TEST', description: data.order.snapshot_title,
        prefill: { name: shipping.name, contact: shipping.phone, email: user.email },
        handler: response => verify(data.order.id, { paymentId: response.razorpay_payment_id, signature: response.razorpay_signature }, attempt),
        modal: { ondismiss: () => send({ type: 'DISMISSED', attempt }) },
      });
      paymentWindow.current = payment;
      payment.on('payment.failed', () => send({ type: 'PAYMENT_FAILED', attempt }));
      payment.open();
    } catch (error) { send({ type: 'ERROR', message: error.message, attempt }); }
  }
  const { phase, order, message } = state;
  const busy = checkoutBusy(phase);
  const paid = phase === 'paid';
  const label = ({
    'loading-sdk': 'Loading payment window...',
    reserving: 'Reserving your copy...',
    'awaiting-payment': 'Continue in the payment window',
    verifying: 'Verifying payment...',
    retryable: 'Retry Razorpay payment - TEST',
  })[phase] || (user ? 'Pay with Razorpay - TEST' : 'Sign in to continue');
  return <section className="test-checkout" aria-busy={busy}>
    <h3>Razorpay test checkout</h3>
    <p>No real money is charged. Test orders do not arrange shipment or charge delivery fees.</p>
    {!paid && <form onSubmit={pay}><fieldset disabled={busy || unavailable}>
      <legend>Delivery details</legend>
      {['name','address','city','state','postalCode','phone'].map(name => <label key={name}>{({name:'Full name',address:'Street address',city:'City',state:'State',postalCode:'PIN code',phone:'Phone'})[name]}<input name={name} required minLength={name === 'postalCode' ? 6 : name === 'phone' ? 10 : name === 'address' ? 5 : 2} maxLength={name === 'postalCode' ? 6 : name === 'phone' ? 15 : name === 'address' ? 200 : 80} pattern={name === 'postalCode' ? '[0-9]{6}' : undefined} /></label>)}
      <button className="button primary full" disabled={busy || unavailable}>{label}</button>
    </fieldset></form>}
    {message && <p role="status">{message}</p>}
    {order && !paid && <button className="button secondary full" disabled={busy} onClick={() => verify(order.id)}>{phase === 'verifying' ? 'Checking payment status...' : 'Check payment status'}</button>}
    <Link className="text-link" href="/orders">View your orders</Link>
  </section>;
}
