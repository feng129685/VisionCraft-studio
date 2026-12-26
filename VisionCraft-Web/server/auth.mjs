import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const SCRYPT_KEYLEN = 64;

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function parseBearerToken(header) {
  const value = String(header || "");
  const match = value.match(/^Bearer\s+(\S+)/i);
  return match ? match[1] : "";
}

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    createdAt: user.createdAt
  };
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, SCRYPT_KEYLEN);
  return `${salt}:${hash.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hashHex] = String(stored || "").split(":");
  if (!salt || !hashHex) return false;
  const actual = await scrypt(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hashHex, "hex");
  if (!expected.length || actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function makeSessionToken() {
  return randomBytes(24).toString("hex");
}

export function findUserByEmail(users, email) {
  return users.find((item) => item.email === email);
}

export function resolveSession(store, token) {
  if (!token) return null;
  const session = store.sessions.find((item) => item.token === token);
  if (!session) return null;
  const user = store.users.find((item) => item.id === session.userId);
  if (!user) return null;
  return { user, session };
}
