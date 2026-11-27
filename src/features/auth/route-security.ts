export function isPublicRegistrationPath(url: string) {
  let pathname: string;
  try { pathname = decodeURIComponent(new URL(url).pathname).replace(/\/+$/, "").toLowerCase(); }
  catch { return true; }
  const suffix = pathname.split("/api/auth/")[1] ?? "";
  return suffix === "sign-up" || suffix.startsWith("sign-up/") || suffix === "signup" || suffix.startsWith("signup/");
}
