import type { User } from "oidc-client-ts";
import { oryca } from "./oryca";

// เรียก Service ผ่าน ORYCA Gateway ด้วย access_token ที่ได้จาก Login with ORYCA
// Gateway ตรวจ token + สิทธิ์ (Package) + นับโควตา แล้วไปเรียก Upstream URL ที่ตั้งไว้ใน Console ให้
// (Gateway เปิด CORS → เว็บเรียกตรงได้ ไม่ต้องผ่าน API ของเรา)
const pointsUrl = import.meta.env.VITE_ORYCA_POINTS_URL as string | undefined;

/** false = ยังไม่ได้ตั้งค่า (ปุ่มแสดงหมุดจาก ORYCA ไม่แสดง) */
export const orycaPointsEnabled = Boolean(oryca && pointsUrl);

const LOGIN_FIRST = "ต้อง Login with ORYCA ในแถบนี้ก่อน ถึงจะแสดงหมุดจาก ORYCA ได้ (ถ้าเข้าสู่ระบบอยู่แล้ว ให้ออกจากระบบแล้วเข้าใหม่ด้วย ORYCA)";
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
  if (res.status === 401) return new Error(`ORYCA ไม่รับ token นี้ กรุณาออกจากระบบแล้ว Login with ORYCA ใหม่${extra}`);
  if (res.status === 403) return new Error(`บัญชี ORYCA นี้ไม่มีสิทธิ์เรียก Service นี้ — ตรวจ Package ใน Console${extra}`);
  if (res.status === 404) return new Error(`ไม่พบ Service นี้ใน ORYCA Gateway — ตรวจ path และ Upstream URL ใน Console${extra}`);
  if (res.status === 429) return new Error(`เรียก ORYCA เกินโควตาแล้ว กรุณารอสักครู่แล้วลองใหม่${extra}`);
  return new Error(`ORYCA Gateway ตอบผิดพลาด ${res.status}${extra}`);
}

const isPoint = (f: GeoJSON.Feature): f is GeoJSON.Feature<GeoJSON.Point> => f?.geometry?.type === "Point";

/** ดึงหมุดจาก Service ใน ORYCA (GeoJSON FeatureCollection) */
export async function fetchOrycaPoints(): Promise<GeoJSON.Feature<GeoJSON.Point>[]> {
  if (!oryca || !pointsUrl) throw new Error("ยังไม่ได้ตั้งค่า ORYCA_POINTS_URL");
  let user = await oryca.getUser();
  if (!user) throw new Error(LOGIN_FIRST);

  let renewed = false;
  if (user.expired) {
    user = await renew(user);
    renewed = true;
  }
  const call = (token: string) =>
    fetch(pointsUrl, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) }).catch(() => {
      throw new Error("เชื่อมต่อ ORYCA Gateway ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
    });

  let res = await call(user.access_token);
  // token ถูกยกเลิก/หมดอายุก่อนเวลาที่เครื่องนี้คิด → ต่ออายุแล้วยิงซ้ำครั้งเดียว
  if (res.status === 401 && !renewed) res = await call((await renew(user)).access_token);
  if (!res.ok) throw await gatewayError(res);

  const data = (await res.json().catch(() => null)) as GeoJSON.FeatureCollection | null;
  if (data?.type !== "FeatureCollection" || !Array.isArray(data.features)) {
    throw new Error("Service ใน ORYCA ไม่ได้ตอบเป็น GeoJSON FeatureCollection — ตรวจ Upstream URL ใน Console");
  }
  const points = data.features.filter(isPoint);
  if (!points.length) throw new Error("Service ใน ORYCA ไม่มีหมุดให้แสดง");
  return points;
}
