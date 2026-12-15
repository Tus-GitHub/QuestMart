export const initialCheckoutState = {
  phase: "idle",
  order: null,
  checkoutKey: null,
  attempt: 0,
  message: "",
};

export function checkoutBusy(phase) {
  return ["loading-sdk", "reserving", "awaiting-payment", "verifying"].includes(phase);
}

// Provider callbacks may arrive out of order, including dismissal after success.
// Only the current attempt can change state, and verification owns its outcome.
export function checkoutTransition(state, event) {
  if (event.type === "START") {
    if (checkoutBusy(state.phase) || state.phase === "paid") return state;
    return {
      ...state,
      phase: "loading-sdk",
      checkoutKey: state.checkoutKey || event.checkoutKey,
      attempt: state.attempt + 1,
      message: "",
    };
  }
  if (event.attempt !== state.attempt) return state;
  switch (event.type) {
    case "SDK_READY":
      return state.phase === "loading-sdk" ? { ...state, phase: "reserving" } : state;
    case "ORDER_READY":
      if (state.phase !== "reserving") return state;
      return { ...state, order: event.order, phase: "awaiting-payment" };
    case "PAYMENT_FAILED":
      return state.phase === "awaiting-payment"
        ? { ...state, message: "Payment failed. You can retry in the payment window." }
        : state;
    case "DISMISSED":
      return state.phase === "awaiting-payment"
        ? { ...state, phase: "retryable", message: "Payment window closed. Your copy remains reserved. Retry payment or check its status." }
        : state;
    case "VERIFY":
      if (!state.order || state.order.id !== event.orderId ||
          !["awaiting-payment", "retryable", "error"].includes(state.phase)) return state;
      return { ...state, phase: "verifying", message: "" };
    case "VERIFIED":
      if (state.phase !== "verifying" || event.order.id !== state.order.id ||
          event.order.payment_status !== "paid") return state;
      return { ...state, phase: "paid", order: event.order, message: "Test payment verified. Order confirmed. No real money was charged." };
    case "ERROR":
      if (!["loading-sdk", "reserving", "awaiting-payment", "verifying"].includes(state.phase)) return state;
      return { ...state, phase: state.order ? "retryable" : "error", message: event.message };
    default:
      return state;
  }
}
