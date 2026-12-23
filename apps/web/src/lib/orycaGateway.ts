import type { User } from "oidc-client-ts";
import { getGatewayToken } from "../api";
import { oryca } from "./oryca";

// เรียก Service ผ่าน ORYCA Gateway ด้วย access_token ที่ได้จาก Login with ORYCA
// Gateway ตรวจ token + สิทธิ์ (Package) + นับโควตา แล้วไปเรียก Upstream URL ที่ตั้งไว้ใน Console ให้
// (Gateway เปิด CORS → เว็บเรียกตรงได้ ไม่ต้องผ่าน API ของเรา)
// Gateway ไม่ส่ง header Authorization ต่อให้ upstream แต่ส่ง query ต่อ → แนบ token ของเรา (อายุ 5 นาที อ่านอย่างเดียว)
// เป็น ?token= ให้ server รู้ว่าใครเรียก (routes/gateway.ts) — ขอใหม่ทุกครั้งที่กด จึงไม่ต้องจัดการหมดอายุ
const gatewayUrl = import.meta.env.VITE_ORYCA_GATEWAY_URL as string | undefined;

/** false = ยังไม่ได้ตั้งค่า (ปุ่มแสดงข้อมูลจาก ORYCA ไม่แสดง) */
export const orycaGatewayEnabled = Boolean(oryca && gatewayUrl);

const LOGIN_FIRST = "ต้อง Login with ORYCA ในแถบนี้ก่อน ถึงจะแสดงข้อมูลจาก ORYCA ได้ (ถ้าเข้าสู่ระบบอยู่แล้ว ให้ออกจากระบบแล้วเข้าใหม่ด้วย ORYCA)";
const EXPIRED = "เซสชันของ ORYCA หมดอายุ กรุณาออกจากระบบแล้ว Login with ORYCA ใหม่";

/** ขอ access_token ใหม่ด้วย refresh_token (access_token อายุ 15 นาที) */
async function renew(user: User): Promise<User> {
  const next = user.refresh_token ? await oryca!.signinSilent().catch(() => null) : null;
  if (!next) throw new Error(EXPIRED);
  return next;
}

/** error จาก Gateway เป็น { code, status, detail } → ข้อความไทยที่บอกว่าต้องทำอะไรต่อ */
async function gatewayError(res: Response) {
  const body = (await res.json().catch(() => null)) as { code?: string; detail?: string } | null;
  const reason = [body?.code, body?.detail].filter(Boolean).join(": ");
  const extra = reason ? ` (${reason})` : "";
  // error ของ server เรา (upstream) มีแค่ { detail } ไม่มี code — เช่น Gateway ไม่ได้ส่ง ?token= ต่อมา
  if (body?.detail && !body.code) return new Error(`server ของเราตอบ ${res.status}: ${body.detail}`);
  if (res.status === 401) return new Error(`ORYCA ไม่รับ token นี้ กรุณาออกจากระบบแล้ว Login with ORYCA ใหม่${extra}`);
  if (res.status === 403) return new Error(`บัญชี ORYCA นี้ไม่มีสิทธิ์เรียก Service นี้ — ตรวจ Package ใน Console${extra}`);
  if (res.status === 404) return new Error(`ไม่พบ Service นี้ใน ORYCA Gateway — ตรวจ path และ Upstream URL ใน Console${extra}`);
  if (res.status === 429) return new Error(`เรียก ORYCA เกินโควตาแล้ว กรุณารอสักครู่แล้วลองใหม่${extra}`);
  return new Error(`ORYCA Gateway ตอบผิดพลาด ${res.status}${extra}`);
}

/** response มาจาก server เรา ไม่ใช่ Gateway (ดูจาก body ที่ไม่มี code) — อ่านจากสำเนา ไม่กิน body ตัวจริง */
const fromUpstream = async (res: Response) => {
  const body = (await res.clone().json().catch(() => null)) as { code?: string; detail?: string } | null;
  return Boolean(body?.detail && !body.code);
};

const SHAPES = new Set(["Point", "LineString", "Polygon"]);
const isShape = (f: GeoJSON.Feature) => SHAPES.has(f?.geometry?.type);

/** ดึงข้อมูลจาก Service ใน ORYCA (GeoJSON FeatureCollection — จุด/เส้น/พื้นที่) */
export async function fetchOrycaFeatures(): Promise<GeoJSON.Feature[]> {
  if (!oryca || !gatewayUrl) throw new Error("ยังไม่ได้ตั้งค่า ORYCA_GATEWAY_URL");
  let user = await oryca.getUser();
  if (!user) throw new Error(LOGIN_FIRST);

  // token ของเรา (ขอจาก API ของเราตรงๆ ด้วย session ของ Supabase) → แนบเป็น ?token=
  const url = new URL(gatewayUrl, window.location.href);
  url.searchParams.set("token", (await getGatewayToken()).token);

  let renewed = false;
  if (user.expired) {
    user = await renew(user);
    renewed = true;
  }
  const call = (token: string) =>
    fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) }).catch(() => {
      throw new Error("เชื่อมต่อ ORYCA Gateway ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
    });

  let res = await call(user.access_token);
  // token ของ ORYCA ถูกยกเลิก/หมดอายุก่อนเวลาที่เครื่องนี้คิด → ต่ออายุแล้วยิงซ้ำครั้งเดียว
  // (401 จาก server เรา = ต่ออายุ ORYCA ไม่ช่วย ไม่ต้องยิงซ้ำให้เปลืองโควตา)
  if (res.status === 401 && !renewed && !(await fromUpstream(res))) res = await call((await renew(user)).access_token);
  if (!res.ok) throw await gatewayError(res);

  const data = (await res.json().catch(() => null)) as GeoJSON.FeatureCollection | null;
  if (data?.type !== "FeatureCollection" || !Array.isArray(data.features)) {
    throw new Error("Service ใน ORYCA ไม่ได้ตอบเป็น GeoJSON FeatureCollection — ตรวจ Upstream URL ใน Console");
  }
  const shapes = data.features.filter(isShape);
  if (!shapes.length) throw new Error("Service ใน ORYCA ไม่มีข้อมูลให้แสดง");
  return shapes;
}
