import test from "node:test";
import assert from "node:assert/strict";
import { checkoutTransition, checkoutBusy, initialCheckoutState } from "../lib/checkout-state.mjs";

function pending() {
  let state = checkoutTransition(initialCheckoutState, { type: "START", checkoutKey: "stable-key" });
  const send = event => { state = checkoutTransition(state, { attempt: state.attempt, ...event }); };
  send({ type: "SDK_READY" });
  send({ type: "ORDER_READY", order: { id: "order-1", payment_status: "pending" } });
  return { get state() { return state; }, send };
}

test("dismissal and failure cannot interrupt verification or overwrite a paid result", () => {
  const flow = pending();
  flow.send({ type: "VERIFY", orderId: "order-1" });
  const verifying = flow.state;
  for (const type of ["DISMISSED", "PAYMENT_FAILED", "VERIFY", "START"]) {
    flow.send({ type, orderId: "order-1" });
    assert.equal(flow.state, verifying);
  }
  flow.send({ type: "VERIFIED", order: { id: "order-1", payment_status: "paid" } });
  const paid = flow.state;
  for (const type of ["DISMISSED", "PAYMENT_FAILED", "ERROR", "START", "VERIFY"]) {
    flow.send({ type, orderId: "order-1" });
    assert.equal(flow.state, paid);
  }
  assert.equal(paid.phase, "paid");
  assert.equal(checkoutBusy(paid.phase), false);
});

test("dismissal retains the reservation and checkout key; callbacks from an old attempt are ignored", () => {
  const flow = pending();
  const order = flow.state.order;
  const previousAttempt = flow.state.attempt;
  flow.send({ type: "DISMISSED" });
  assert.equal(flow.state.phase, "retryable");
  assert.equal(flow.state.order, order);
  flow.send({ type: "START", checkoutKey: "new-key" });
  assert.equal(flow.state.checkoutKey, "stable-key");
  flow.send({ type: "SDK_READY" });
  flow.send({ type: "ORDER_READY", order });
  const retry = flow.state;
  for (const type of ["DISMISSED", "PAYMENT_FAILED", "VERIFY", "ERROR"]) {
    flow.send({ type, attempt: previousAttempt, orderId: order.id });
    assert.equal(flow.state, retry);
  }
});

test("failed provider attempts stay in the provider window; verification errors allow reconciliation", () => {
  const flow = pending();
  flow.send({ type: "PAYMENT_FAILED" });
  assert.equal(flow.state.phase, "awaiting-payment");
  assert.equal(checkoutBusy(flow.state.phase), true);
  flow.send({ type: "VERIFY", orderId: "other-order" });
  assert.equal(flow.state.phase, "awaiting-payment");
  flow.send({ type: "VERIFY", orderId: "order-1" });
  flow.send({ type: "VERIFIED", order: { id: "order-1", payment_status: "pending" } });
  assert.equal(flow.state.phase, "verifying");
  flow.send({ type: "ERROR", message: "Not captured yet" });
  assert.equal(flow.state.phase, "retryable");
  flow.send({ type: "VERIFY", orderId: "order-1" });
  assert.equal(flow.state.phase, "verifying");
});

test("SDK and reservation failures allow retry without changing the idempotency key", () => {
  for (const sdkReady of [false, true]) {
    let state = checkoutTransition(initialCheckoutState, { type: "START", checkoutKey: "key" });
    if (sdkReady) state = checkoutTransition(state, { type: "SDK_READY", attempt: 1 });
    state = checkoutTransition(state, { type: "ERROR", attempt: 1, message: "Unavailable" });
    assert.equal(state.phase, "error");
    assert.equal(checkoutBusy(state.phase), false);
    state = checkoutTransition(state, { type: "START", checkoutKey: "other" });
    assert.equal(state.phase, "loading-sdk");
    assert.equal(state.checkoutKey, "key");
  }
});
