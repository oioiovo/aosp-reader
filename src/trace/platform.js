// Protocol models for framework APIs whose implementations are generated or
// deferred by a runtime. These names never select a business endpoint.
const schedulers = new Set([
  "post",
  "postDelayed",
  "postAtTime",
  "execute",
  "submit",
  "runOnUiThread",
]);
const sends = new Set([
  "sendMessage",
  "sendEmptyMessage",
  "sendMessageDelayed",
  "sendEmptyMessageDelayed",
  "obtainMessage",
  "sendMessageAtTime",
]);
export const scheduled = (name) => schedulers.has(name);
export const sendsMessage = (name) => sends.has(name);
export const consumesMessage = (name) =>
  name === "handleMessage" || name === "dispatchMessage";
export const stubBase = (type) =>
  type?.endsWith(".Stub") ? type.slice(0, -5) : undefined;
export function binderCandidates(iface) {
  return /^I[A-Z]/.test(iface)
    ? [iface.slice(1) + "Service", iface.slice(1) + "Native"]
    : [];
}
