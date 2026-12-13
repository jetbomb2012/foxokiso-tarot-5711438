const SESSION_TTL = 60 * 60 * 8;
const COOKIE_NAME = "foxokiso_session";
const ALLOWED_CHAPTER = /^[CG]_chapter_\d{2}_[a-z0-9_]+\.md$/i;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}
function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function unb64url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
async function issueSession(email, secret) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ email, exp: Math.floor(Date.now()/1000) + SESSION_TTL })));
  const signature = b64url(await hmac(secret, payload));
  return payload + "." + signature;
}
async function readSession(request, secret) {
  const raw = request.headers.get("Cookie") || "";
  const match = raw.match(new RegExp("(?:^|;\\s*)" + COOKIE_NAME + "=([^;]+)"));
  if (!match) return null;
  const parts = match[1].split(".");
  if (parts.length !== 2) return null;
  const expected = await hmac(secret, parts[0]);
  let supplied;
  try { supplied = unb64url(parts[1]); } catch { return null; }
  if (expected.length !== supplied.length || !expected.every((v, i) => v === supplied[i])) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
    if (!data.email || data.exp < Math.floor(Date.now()/1000)) return null;
    return data;
  } catch { return null; }
}
function cookie(value, maxAge) {
  return `${COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
async function verifyGoogleCredential(credential, env) {
  const response = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(credential));
  if (!response.ok) throw new Error("Google token validation failed");
  const claims = await response.json();
  if (claims.aud !== env.GOOGLE_CLIENT_ID) throw new Error("Wrong Google OAuth audience");
  if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss)) throw new Error("Wrong token issuer");
  if (Number(claims.exp) <= Math.floor(Date.now()/1000)) throw new Error("Google token expired");
  if (claims.email_verified !== "true" || !claims.email) throw new Error("Google email is not verified");
  const allow = (env.ALLOWED_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
  if (allow.length && !allow.includes(claims.email.toLowerCase())) throw new Error("This Google account is not on the pilot allowlist");
  return claims.email.toLowerCase();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "allow": "GET,POST,OPTIONS" } });
    if (!env.GOOGLE_CLIENT_ID || !env.SESSION_SECRET || !env.BOOK_CONTENT) return json({ error: "Worker is not configured" }, 503);

    if (url.pathname === "/api/auth/google" && request.method === "POST") {
      try {
        const body = await request.json();
        if (typeof body.credential !== "string" || body.credential.length > 10000) return json({ error: "Invalid credential" }, 400);
        const email = await verifyGoogleCredential(body.credential, env);
        const token = await issueSession(email, env.SESSION_SECRET);
        return json({ authenticated: true, email }, 200, { "set-cookie": cookie(token, SESSION_TTL) });
      } catch (error) {
        return json({ error: error.message || "Authentication failed" }, 401);
      }
    }

    if (url.pathname === "/api/auth/session" && request.method === "GET") {
      const session = await readSession(request, env.SESSION_SECRET);
      return json(session ? { authenticated: true, email: session.email } : { authenticated: false }, session ? 200 : 401);
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      return json({ authenticated: false }, 200, { "set-cookie": cookie("", 0) });
    }

    if (url.pathname.startsWith("/api/chapters/") && request.method === "GET") {
      const session = await readSession(request, env.SESSION_SECRET);
      if (!session) return json({ error: "Sign-in required" }, 401);
      const filename = decodeURIComponent(url.pathname.slice("/api/chapters/".length));
      if (!ALLOWED_CHAPTER.test(filename)) return json({ error: "Chapter not found" }, 404);
      const object = await env.BOOK_CONTENT.get(filename);
      if (object === null) return json({ error: "Chapter not found" }, 404);
      return new Response(object, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
    }
    return json({ error: "Not found" }, 404);
  },
};
