import "server-only";

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value && process.env.NODE_ENV === "production") throw new Error(`${name} is required`);
  return value;
}

const baseURL = required("APP_BASE_URL") ?? "http://localhost:3000";
const trustedOrigins = (process.env.TRUSTED_ORIGINS ?? baseURL).split(",").map((value) => value.trim()).filter(Boolean);
if (trustedOrigins.some((origin) => origin.includes("*"))) throw new Error("TRUSTED_ORIGINS cannot contain wildcards");
const allowedProxyHeaders = new Set(["x-forwarded-for", "x-real-ip", "cf-connecting-ip"]);
const trustedProxyHeaders = (process.env.TRUSTED_PROXY_HEADERS ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
if (trustedProxyHeaders.some((header) => !allowedProxyHeaders.has(header))) throw new Error("TRUSTED_PROXY_HEADERS contains an unsupported header");
const trustedProxyCidrs = (process.env.TRUSTED_PROXY_CIDRS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
if ((trustedProxyHeaders.length > 0) !== (trustedProxyCidrs.length > 0)) throw new Error("TRUSTED_PROXY_HEADERS and TRUSTED_PROXY_CIDRS must be configured together");

export const env = {
  baseURL,
  authURL: required("BETTER_AUTH_URL") ?? baseURL,
  authSecret: required("BETTER_AUTH_SECRET") ?? "development-only-secret-change-before-production-0001",
  setupToken: required("SETUP_TOKEN") ?? "development-setup-token-change-me",
  trustedOrigins,
  trustedProxyHeaders,
  trustedProxyCidrs,
  supportedCurrencies: (process.env.SUPPORTED_CURRENCIES ?? "AUD,CAD,CHF,CNY,EUR,GBP,HKD,INR,JPY,KRW,KWD,NZD,SGD,THB,USD").split(",").map((value) => value.trim().toUpperCase()).filter((value) => /^[A-Z]{3}$/.test(value)),
  allowDemoMode: process.env.ALLOW_DEMO_MODE === "true",
};
