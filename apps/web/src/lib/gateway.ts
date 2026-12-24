import type { User } from "oidc-client-ts";
import { oryca } from "./oryca";
import { accessToken, supabase } from "./supabase";

// เรียก API ของเราผ่าน ORYCA Gateway (แผนเต็ม: docs/gateway-plan.md)
// Gateway ตรวจ access_token ของ ORYCA + แพ็กเกจ + นับโควตา แล้วส่งต่อให้ API ของเรา แต่ตัด Authorization ทิ้ง
// → แนบ token ของเรา (อายุ 5 นาที, ขอจาก POST /api/gateway-token) เป็น ?token= ให้ server รู้ว่าใครเรียก
// ORYCA_GATEWAY_BASE_URL = URL ของ Service ถึง BasePath — path ใน Gateway ตั้งให้ตรงกับ path ของ API ตัดคำว่า /api
const base = (import.meta.env.VITE_ORYCA_GATEWAY_BASE_URL as string | undefined)?.replace(/\/+$/, "");

/**
 * false = เรียก API ตรงทั้งหมด (ยังไม่ได้ตั้ง ORYCA / ORYCA_GATEWAY_BASE_URL)
 * เป็นฟังก์ชัน ไม่ใช่ค่าคงที่: import วนกัน (oryca.ts → api.ts → ไฟล์นี้) — อ่าน `oryca` ตอนโหลดไฟล์อาจยังไม่พร้อม
 */
const gatewayBaseEnabled = () => Boolean(oryca && base);

// เรียกตรงเสมอ: login (ยังไม่มี session), ขอ token (ไก่กับไข่), ปุ่มข้อมูลจาก ORYCA (เรียก Gateway เอง), demo, health
const DIRECT = /^\/api\/(auth|gateway-token|gateway|demo|health)(\/|\?|$)/;

/**
 * request นี้ควรผ่าน Gateway ไหม
 * PATCH: Gateway ไม่รองรับ (405) / keepalive: ตอนปิดหน้าต้องส่งทันที รอขอ token ไม่ได้
 */
export function shouldUseGateway(url: string, init?: RequestInit) {
  if (!gatewayBaseEnabled() || !url.startsWith("/api/") || DIRECT.test(url)) return false;
  const method = (init?.method ?? "GET").toUpperCase();
  return method !== "PATCH" && !init?.keepalive;
}

const NETWORK = "เชื่อมต่อ ORYCA Gateway ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่";
const EXPIRED = "เซสชันของ ORYCA หมดอายุ กรุณาเข้าสู่ระบบใหม่";

/**
 * ขอ access_token ใหม่ด้วย refresh_token (access_token อายุ 15 นาที)
 * ไม่สำเร็จ → อ่านจากที่เก็บอีกรอบ: แถบอื่นอาจต่ออายุไปก่อนแล้ว (refresh_token ใช้ได้ครั้งเดียว)
 */
export async function renewOryca(): Promise<User> {
  const current = await oryca!.getUser();
  const next = current?.refresh_token ? await oryca!.signinSilent().catch(() => null) : null;
  if (next) return next;
  const stored = await oryca!.getUser();
  if (stored && !stored.expired && stored.access_token !== current?.access_token) return stored;
  throw new Error(EXPIRED);
}

/** response มาจาก server เรา ไม่ใช่ Gateway (body มีแค่ { detail } ไม่มี code) — อ่านจากสำเนา ไม่กิน body ตัวจริง */
export async function fromUpstream(res: Response) {
  const body = (await res.clone().json().catch(() => null)) as { code?: string; detail?: string } | null;
  return Boolean(body?.detail && !body.code);
}

/** error จาก Gateway เป็น { code, status, detail } → ข้อความไทยที่บอกว่าต้องทำอะไรต่อ */
export async function gatewayError(res: Response) {
  const body = (await res.json().catch(() => null)) as { code?: string; detail?: string } | null;
  const reason = [body?.code, body?.detail].filter(Boolean).join(": ");
  const extra = reason ? ` (${reason})` : "";
  if (body?.detail && !body.code) return new Error(`server ของเราตอบ ${res.status}: ${body.detail}`);
  if (res.status === 401) return new Error(`ORYCA ไม่รับ token นี้ กรุณาออกจากระบบแล้ว Login with ORYCA ใหม่${extra}`);
  if (res.status === 402) return new Error(`แพ็กเกจของแอปใน ORYCA หมดหรือยังไม่ได้ชำระ${extra}`);
  if (res.status === 403) return new Error(`บัญชี ORYCA นี้ไม่มีสิทธิ์เรียก Service นี้ — ตรวจ Package ใน Console${extra}`);
  if (res.status === 404) return new Error(`ไม่พบ path นี้ใน ORYCA Gateway — ตรวจ path และ Upstream URL ใน Console${extra}`);
  if (res.status === 405) return new Error(`ORYCA Gateway ไม่เปิด method นี้ให้ path นี้ — ตรวจ method ใน Console${extra}`);
  if (res.status === 429) return new Error(`เรียก ORYCA เกินโควตาแล้ว กรุณารอสักครู่แล้วลองใหม่${extra}`);
  return new Error(`ORYCA Gateway ตอบผิดพลาด ${res.status}${extra}`);
}

// ---------- token ของเรา (cache ใน memory ใช้ซ้ำจนเหลือไม่ถึง 30 วิ) ----------
const MARGIN_MS = 30_000;
let cached: { token: string; until: number } | null = null;
let pending: Promise<string> | null = null;
// เปลี่ยนบัญชี / ออกจากระบบ → token เดิมเป็นของอีกคน ห้ามใช้ต่อ
supabase?.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN" || event === "SIGNED_OUT") cached = null;
});

async function ourToken(force: boolean): Promise<string> {
  if (!force && cached && cached.until - MARGIN_MS > Date.now()) return cached.token;
  // หลาย request พร้อมกันตอนเปิดหน้า → ขอ token แค่ครั้งเดียว
  pending ??= (async () => {
    const bearer = await accessToken();
    if (!bearer) throw new Error("ต้องเข้าสู่ระบบก่อน");
    const res = await fetch("/api/gateway-token", { method: "POST", headers: { Authorization: `Bearer ${bearer}` } });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.detail ?? `ขอ token สำหรับ ORYCA Gateway ไม่สำเร็จ (${res.status})`);
    cached = { token: body.token, until: Date.now() + body.expires_in * 1000 };
    return body.token as string;
  })().finally(() => (pending = null));
  return pending;
}

/** ต่อ ORYCA ไม่ได้แล้ว (refresh_token หมด/ถูกยกเลิก) → ออกจากระบบ ให้ login ใหม่ แทนการค้างอยู่กับ session ที่ใช้ไม่ได้ */
async function renewOrSignOut(): Promise<User> {
  try {
    return await renewOryca();
  } catch (e) {
    await supabase?.auth.signOut();
    await oryca?.removeUser().catch(() => undefined);
    throw e;
  }
}

/**
 * ยิง request ผ่าน Gateway — คืน null = เครื่องนี้ไม่มี token ของ ORYCA (เช่น session เดิมก่อนเปลี่ยนมาใช้ ORYCA) ให้เรียกตรงแทน
 * คืน Response ของ server เรา (สำเร็จหรือ error { detail }) / error ของ Gateway โยนเป็นข้อความไทย
 */
export async function gatewayFetch(url: string, init: RequestInit, headers: Record<string, string>): Promise<Response | null> {
  let user = await oryca?.getUser();
  if (!user) return null;
  if (user.expired) user = await renewOrSignOut();

  const call = (orycaToken: string, token: string) => {
    const target = new URL(base + url.slice("/api".length), window.location.href);
    target.searchParams.set("token", token);
    return fetch(target, { ...init, headers: { ...headers, Authorization: `Bearer ${orycaToken}` } }).catch(() => {
      throw new Error(NETWORK);
    });
  };

  let orycaToken = user.access_token;
  let token = await ourToken(false);
  let res = await call(orycaToken, token);
  // ยิงซ้ำครั้งเดียว: 401 จาก server เรา = token ของเราหมดอายุ → ขอใหม่ / 401 จาก Gateway = token ของ ORYCA ใช้ไม่ได้ → ต่ออายุ
  if (res.status === 401) {
    if (await fromUpstream(res)) token = await ourToken(true);
    else orycaToken = (await renewOrSignOut()).access_token;
    res = await call(orycaToken, token);
  }
  if (!res.ok && !(await fromUpstream(res))) throw await gatewayError(res);
  return res;
}
