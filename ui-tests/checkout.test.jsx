import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, test, expect, vi } from "vitest";
import TestCheckout from "../app/components/TestCheckout";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../lib/client-api.mjs", () => ({ api: mocks.api }));
vi.mock("next/link", () => ({ default: ({ children, ...props }) => <a {...props}>{children}</a> }));

const order = { id: "order-1", provider_order_id: "order_test", snapshot_price_paise: 12300, snapshot_title: "Game", payment_status: "pending" };
const user = { _id: "buyer", email: "buyer@example.test" };
let host, root, windows, verification;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  windows = [];
  verification = Promise.withResolvers();
  window.Razorpay = class {
    constructor(options) { this.options = options; this.handlers = {}; this.open = vi.fn(); this.close = vi.fn(); windows.push(this); }
    on(event, callback) { this.handlers[event] = callback; }
  };
  mocks.api.mockReset().mockImplementation(path => path === "/api/checkout"
    ? Promise.resolve({ order, key: "rzp_test_example" })
    : verification.promise);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.Razorpay;
  document.querySelectorAll('script[src*="checkout.razorpay.com"]').forEach(script => script.remove());
});
async function render(props = {}) {
  await act(async () => root.render(<TestCheckout listingId="listing-1" user={user} openAuth={vi.fn()} {...props} />));
}
function submit() {
  host.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}
function statusButton() { return [...host.querySelectorAll("button")].find(button => /payment status/i.test(button.textContent)); }

test("duplicate submits and provider callbacks cannot overlap verification or erase success", async () => {
  await render();
  await act(async () => { submit(); submit(); });
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(windows).toHaveLength(1);
  expect(host.textContent).toContain("Continue in the payment window");
  await act(async () => {
    windows[0].options.handler({ razorpay_payment_id: "pay_test", razorpay_signature: "signature" });
    windows[0].options.handler({ razorpay_payment_id: "pay_test", razorpay_signature: "signature" });
    windows[0].options.modal.ondismiss();
    windows[0].handlers["payment.failed"]();
  });
  expect(mocks.api).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("Verifying payment...");
  expect(statusButton().disabled).toBe(true);
  expect(host.textContent).not.toContain("window closed");
  await act(async () => verification.resolve({ order: { ...order, payment_status: "paid" } }));
  await act(async () => windows[0].options.modal.ondismiss());
  expect(host.textContent).toContain("Test payment verified");
  expect(host.querySelector("form")).toBeNull();
});

test("dismissal preserves the order and manual reconciliation can fail then succeed", async () => {
  await render();
  await act(async () => submit());
  await act(async () => windows[0].options.modal.ondismiss());
  expect(statusButton().disabled).toBe(false);
  await act(async () => statusButton().click());
  await act(async () => verification.reject(new Error("Not captured yet")));
  expect(host.textContent).toContain("Use Check payment status to retry");
  expect(statusButton().disabled).toBe(false);
  verification = Promise.withResolvers();
  await act(async () => statusButton().click());
  await act(async () => verification.resolve({ order: { ...order, payment_status: "paid" } }));
  expect(host.textContent).toContain("Test payment verified");
});

test("retry reuses the checkout key and ignores callbacks from the previous window", async () => {
  await render();
  await act(async () => submit());
  const checkoutKey = JSON.parse(mocks.api.mock.calls[0][1].body).checkoutKey;
  await act(async () => windows[0].options.modal.ondismiss());
  await act(async () => submit());
  expect(JSON.parse(mocks.api.mock.calls[1][1].body).checkoutKey).toBe(checkoutKey);
  await act(async () => {
    windows[0].options.modal.ondismiss();
    windows[0].options.handler({ razorpay_payment_id: "pay_old", razorpay_signature: "signature" });
  });
  expect(mocks.api).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("Continue in the payment window");
  await act(async () => windows[1].handlers["payment.failed"]());
  expect(host.textContent).toContain("retry in the payment window");
  expect(host.querySelector("fieldset").disabled).toBe(true);
});

test("SDK failure re-enables checkout and retry can load the SDK", async () => {
  const Razorpay = window.Razorpay;
  delete window.Razorpay;
  await render();
  await act(async () => submit());
  expect(host.textContent).toContain("Loading payment window...");
  await act(async () => document.querySelector('script[src*="checkout.razorpay.com"]').dispatchEvent(new Event("error")));
  expect(host.textContent).toContain("Payment window could not load");
  expect(host.querySelector("fieldset").disabled).toBe(false);
  vi.useFakeTimers();
  try {
    await act(async () => {
      submit();
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(host.textContent).toContain("Payment window could not load");
    expect(host.querySelector("fieldset").disabled).toBe(false);
    expect(document.querySelector('script[src*="checkout.razorpay.com"]')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
  await act(async () => submit());
  await act(async () => {
    window.Razorpay = Razorpay;
    document.querySelector('script[src*="checkout.razorpay.com"]').dispatchEvent(new Event("load"));
  });
  expect(windows).toHaveLength(1);
});

test("account changes close the old window and discard its callbacks and order", async () => {
  await render();
  await act(async () => submit());
  await render({ user: { ...user, _id: "other-buyer" } });
  expect(windows[0].close).toHaveBeenCalledTimes(1);
  await act(async () => {
    windows[0].options.handler({ razorpay_payment_id: "pay_old", razorpay_signature: "signature" });
    windows[0].options.modal.ondismiss();
  });
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(statusButton()).toBeUndefined();
  expect(host.textContent).not.toContain("remains reserved");
});

test("an unpaid confirmation response remains retryable", async () => {
  await render();
  await act(async () => submit());
  await act(async () => {
    windows[0].options.handler({ razorpay_payment_id: "pay_test", razorpay_signature: "signature" });
  });
  await act(async () => verification.resolve({ order }));
  expect(host.textContent).not.toContain("Test payment verified");
  expect(host.textContent).toContain("Payment is not captured yet");
  expect(statusButton().disabled).toBe(false);
});
