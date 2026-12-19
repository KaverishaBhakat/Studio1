// HMAC-SHA256 request signing shared by Convex and FastAPI.
// Canonical string: `${timestamp}.${nonce}.${body}`; signature is lowercase hex.

const encoder = new TextEncoder();

async function key(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  const out = new Uint8Array(new ArrayBuffer(32));
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function sign(secret: string, timestamp: string, nonce: string, body: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await key(secret, "sign"), encoder.encode(`${timestamp}.${nonce}.${body}`));
  return toHex(sig);
}

/** Constant-time verification via WebCrypto `verify`. */
export async function verify(secret: string, timestamp: string, nonce: string, body: string, signature: string): Promise<boolean> {
  const raw = fromHex(signature);
  if (!raw) return false;
  return crypto.subtle.verify("HMAC", await key(secret, "verify"), raw, encoder.encode(`${timestamp}.${nonce}.${body}`));
}

export function randomNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}
