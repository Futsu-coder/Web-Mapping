import { matchesGateway } from "./gatewayRules";
import { toStoredProps } from "./lib/featureMeta";
import type { FieldValue, FieldValues, Layer, LayerField, LayerPref, RelatedRecord, RelatedTable } from "./lib/layers";
import { orycaAccessToken, renewOrycaToken } from "./lib/orycaClient";
import { accessToken, supabase } from "./lib/supabase";

export type GeomType = "Point" | "LineString" | "Polygon";

/**
 * ฟิลด์ที่ผู้ใช้กรอก — เก็บใน properties ของ GeoJSON Feature แบบแบน: name, description, layer_id + ค่าของแต่ละหัวข้อ (key f_xxxx)
 * layerId ไม่มี = feature ไม่อยู่ใน layer
 */
export type FeatureProps = {
  name: string;
  description?: string;
  layerId?: number;
  values?: FieldValues;
};

/** properties ตามที่เก็บจริงใน GeoJSON (แบน) — API ตอบ layer_id: null เมื่อไม่อยู่ใน layer */
export type StoredProps = Omit<FeatureProps, "layerId" | "values"> & { layer_id?: number | null; [key: string]: unknown };

/** ฟิลด์ที่ server ใส่ให้ (เจ้าของ feature) — feature ในโหมดทดลองไม่มีเจ้าของ */
export type FeatureOwner = { owner_id: string | null; owner_name: string | null };

export type ApiFeature = GeoJSON.Feature<GeoJSON.Geometry, StoredProps & FeatureOwner & { geom_type: GeomType }> & {
  id: number;
};

export type Member = { id: string; username: string; userNo: number; joinedAt: string };
export type Me = {
  user: { id: string; username: string; userNo: number };
  group: { id: number; name: string; ownerId: string };
  members: Member[];
};
export type Invitation = { id: number; groupId: number; groupName: string; inviterName: string; createdAt: string };

// ---------- ORYCA Gateway ----------
// base URL ของ service ใน Gateway (เช่น https://<oryca>/gateway/api/resources/web-mapping/v1) — ไม่ตั้ง = เรียก /api ตรงทั้งหมด
const GATEWAY_BASE = (import.meta.env.VITE_ORYCA_GATEWAY_BASE_URL as string | undefined)?.replace(/\/+$/, "");
/**
 * URL ของ Gateway สำหรับ request นี้ (แทน /api ด้วย base) — ไม่ผ่าน Gateway → null
 * path + method ที่เข้า Gateway อยู่ใน gatewayRules.ts
 * keepalive (ส่งตอนปิดแท็บ) เรียกตรงเสมอ: ต่ออายุ token ไม่ทัน + keepalive ข้าม origin อาจไม่ผ่าน CORS preflight
 * direct = ผู้เรียกขอเรียกตรงเอง (โหลดซ้ำเบื้องหลังที่ระบบทำเอง ไม่ใช่ผู้ใช้กด → ไม่ให้ Gateway นับ/กินโควตา)
 */
function gatewayUrl(url: string, method: string, keepalive = false, direct = false): string | null {
  if (!GATEWAY_BASE || keepalive || direct || !matchesGateway(url, method)) return null;
  return GATEWAY_BASE + url.slice("/api".length);
}

/** error จาก Gateway เอง (ไม่ใช่ API ของเรา) → ข้อความไทย */
function gatewayError(status: number): string {
  if (status === 401) return "token ของ ORYCA หมดอายุ กรุณาเข้าสู่ระบบใหม่";
  if (status === 403) return "บัญชี ORYCA นี้ไม่มีสิทธิ์ใช้ service นี้ (package ของแอป)";
  if (status === 404) return "ไม่พบ path นี้ใน ORYCA Gateway (ยังไม่ได้ลงทะเบียน?)";
  if (status === 429) return "เรียก ORYCA Gateway ถี่เกินไป / โควตาหมด ลองใหม่ภายหลัง";
  return `ORYCA Gateway ตอบ ${status}`;
}

async function request<T>(url: string, init?: RequestInit, direct = false): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const viaGateway = gatewayUrl(url, method, init?.keepalive, direct);
  if (viaGateway) {
    const oryca = await orycaAccessToken();
    if (oryca.state === "ok") return requestGateway<T>(viaGateway, init, oryca.token);
    // login ด้วย ORYCA แต่ token หมดอายุ → แจ้ง error ไม่แอบเรียก /api ตรง (Gateway จะไม่นับ แล้วเราไม่รู้ตัว)
    if (oryca.state === "expired") throw new Error(gatewayError(401));
    // ไม่มี ORYCA user (login แบบรหัสผ่าน / แถบใหม่) → เรียก /api ตรงด้วย Supabase token
  }

  const headers: Record<string, string> = {};
  if (init?.body) headers["Content-Type"] = "application/json";
  const token = await accessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    // token หมดอายุ / บัญชีถูกลบ → ออกจากระบบ (App กลับเป็นโหมดทดลอง)
    if (res.status === 401 && token) void supabase?.auth.signOut();
    throw new Error(await errorDetail(res));
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

/** API ตอบ { detail } (ของเรา) หรือ { summary } (validation ของ Elysia) */
async function errorDetail(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return body?.detail ?? body?.summary ?? `${res.status} ${res.statusText}`;
}

/**
 * เรียกผ่าน ORYCA Gateway ด้วย access_token ของ ORYCA (Gateway ส่ง Authorization ต่อให้ API → auth.ts ตรวจเอง)
 * 401 → ต่ออายุ token แล้วยิงซ้ำ 1 ครั้ง / ยังไม่ผ่าน → ออกจากระบบ (ไม่แอบเรียกตรงข้าม Gateway)
 */
async function requestGateway<T>(url: string, init: RequestInit | undefined, token: string): Promise<T> {
  const send = (t: string) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${t}` };
    if (init?.body) headers["Content-Type"] = "application/json";
    return fetch(url, { ...init, headers });
  };

  let res = await send(token);
  if (res.status === 401) {
    const renewed = await renewOrycaToken();
    if (renewed) res = await send(renewed);
  }
  if (!res.ok) {
    if (res.status === 401) void supabase?.auth.signOut();
    // body มี detail = API ของเราตอบ (ส่งผ่าน Gateway มา) / ไม่มี = Gateway ตอบเอง
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail ?? body?.summary ?? gatewayError(res.status));
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

// ---------- features (ต้อง login) ----------
const BASE = "/api/features";

// ขาเข้าเป็น GeoJSON Feature เสมอ (properties แบบแบน)
const toBody = (geometry: GeoJSON.Geometry, props: FeatureProps) => ({
  type: "Feature",
  geometry,
  properties: toStoredProps(props),
});

// id ที่ลบไปแล้ว (เราเอง หรือ Realtime แจ้งว่าคนอื่นลบ) — โหลดรายการผ่าน ORYCA Gateway อาจได้ข้อมูลเก่าก่อนลบ
// (สงสัยว่า Gateway cache GET) → feature ที่ลบแล้วโผล่กลับมาจนกว่าจะรีเฟรช; id เป็น serial ไม่ถูกใช้ซ้ำ จึงกรองทิ้งได้ตลอด
const deletedIds = new Set<number>();
export const markDeleted = (id: number) => void deletedIds.add(id);

/** direct = โหลดซ้ำเบื้องหลัง (กลับมาที่แท็บ / Realtime ต่อใหม่) → เรียก /api ตรง; โหลดครั้งแรก/ลองใหม่ = ผ่าน Gateway */
export const listFeatures = (direct = false) =>
  request<GeoJSON.FeatureCollection>(BASE, undefined, direct).then((c) =>
    (c.features as ApiFeature[]).filter((f) => !deletedIds.has(f.id)),
  );

// id ที่เราเพิ่งเขียนเอง — Realtime จะส่งกลับมาอีกรอบ ไม่ต้องโหลดซ้ำ (ลด request ที่แย่งกับการบันทึก)
const ECHO_MS = 2000;
const recentWrites = new Map<number, number>();
const markWrite = (id: number) => void recentWrites.set(id, Date.now() + ECHO_MS);
/** true = เป็นการเขียนของเราเอง (ใช้ได้ครั้งเดียวต่อการเขียน) */
export const isOwnEcho = (id: number) => {
  const until = recentWrites.get(id);
  if (until === undefined) return false;
  recentWrites.delete(id);
  return until > Date.now();
};

export const createFeature = (geometry: GeoJSON.Geometry, props: FeatureProps) =>
  request<ApiFeature>(BASE, json("POST", toBody(geometry, props))).then((f) => (markWrite(f.id), f));

/**
 * JSON Merge Patch: ส่งเฉพาะส่วนที่เปลี่ยน, null = ลบ key
 * layer_id = ย้ายไป layer อื่น (server ไม่รับ null — ค่าของหัวข้อ layer เดิมถูกล้าง), f_xxxx = ค่าของหัวข้อ
 */
export type FeaturePatch = {
  geometry?: GeoJSON.Geometry;
  properties?: { name?: string; description?: string | null; layer_id?: number | null; [key: string]: FieldValue | null | undefined };
};

export const patchFeature = (id: number, patch: FeaturePatch) => {
  markWrite(id);
  return request<ApiFeature>(`${BASE}/${id}`, json("PATCH", { type: "Feature", ...patch })).catch((e) => {
    recentWrites.delete(id);
    throw e;
  });
};

export const deleteFeature = (id: number) =>
  request<void>(`${BASE}/${id}`, { method: "DELETE" }).then(() => markDeleted(id));

export const getFeature = (id: number) => request<ApiFeature>(`${BASE}/${id}`);

// ---------- layer / ตารางย่อย / แถว (ต้อง login; สร้าง/แก้โครงสร้างได้เฉพาะเจ้าของ group) ----------
type ApiTable = Omit<RelatedTable, "countKey"> & { countKey: string | null };
// API ตอบ count_key = null เมื่อนับจำนวนแถว → ในเว็บใช้ undefined
const fromApiTable = ({ countKey, ...t }: ApiTable): RelatedTable => (countKey ? { ...t, countKey } : t);
type LayerBody = { name?: string; color?: string; fields?: LayerField[] };
type TableBody = { name?: string; fields?: LayerField[]; countKey?: string | null };

export const layerApi = {
  /** layer + ตารางย่อยทั้งหมดของ group */
  list: () =>
    request<{ layers: Layer[]; tables: ApiTable[] }>("/api/layers").then((d) => ({
      layers: d.layers,
      tables: d.tables.map(fromApiTable),
    })),
  create: (body: Omit<Layer, "id">) => request<Layer>("/api/layers", json("POST", body)),
  patch: (id: number, body: LayerBody) => request<Layer>(`/api/layers/${id}`, json("PATCH", body)),
  /** feature ใน layer ถูกลบด้วย */
  remove: (id: number) => request<void>(`/api/layers/${id}`, { method: "DELETE" }),
  /** ย้ายหัวข้อไปเป็นตารางย่อย (ค่าเดิมกลายเป็นแถวแรกของแต่ละ feature) */
  fieldToTable: (layerId: number, key: string, name?: string) =>
    request<ApiTable>(`/api/layers/${layerId}/fields/${key}/to-table`, json("POST", { name })).then(fromApiTable),

  createTable: (body: TableBody & { layerId: number; name: string }) =>
    request<ApiTable>("/api/related-tables", json("POST", body)).then(fromApiTable),
  patchTable: (id: number, body: TableBody) =>
    request<ApiTable>(`/api/related-tables/${id}`, json("PATCH", body)).then(fromApiTable),
  removeTable: (id: number) => request<void>(`/api/related-tables/${id}`, { method: "DELETE" }),

  listRecords: () => request<RelatedRecord[]>("/api/related-records"),
  createRecord: (body: { tableId: number; featureId: number; values: FieldValues }) =>
    request<RelatedRecord>("/api/related-records", json("POST", body)),
  /** แทนค่าทั้งแถว */
  patchRecord: (id: number, values: FieldValues) =>
    request<RelatedRecord>(`/api/related-records/${id}`, json("PATCH", { values })),
  removeRecord: (id: number) => request<void>(`/api/related-records/${id}`, { method: "DELETE" }),
};

// ---------- บัญชี / group / คำเชิญ ----------
export const signup = (username: string, password: string) =>
  request<{ username: string }>("/api/auth/signup", json("POST", { username, password }));

/** ส่ง id_token ของ ORYCA ให้ server ตรวจ → token_hash สำหรับ supabase.auth.verifyOtp (ใช้ครั้งเดียว) */
export const loginWithOryca = (idToken: string) =>
  request<{ token_hash: string; username: string }>("/api/auth/oryca", json("POST", { id_token: idToken }));

export const getMe = () => request<Me>("/api/me");

export const renameGroup = (name: string) => request<Me["group"]>("/api/group", json("PATCH", { name }));

export const leaveGroup = () => request<void>("/api/group/leave", { method: "POST" });

/** target = UserID (#1024 / 1024) หรือ username */
export const invite = (target: string) =>
  request<{ username: string; userNo: number }>("/api/invitations", json("POST", { target }));

export const listInvitations = () => request<Invitation[]>("/api/invitations");

export const answerInvitation = (id: number, action: "accept" | "reject") =>
  request<void>(`/api/invitations/${id}/${action}`, { method: "POST" });

// ---------- การแจ้งเตือน (กระดิ่ง) ----------
export type NotificationKind = "invitation" | "member";
export type AppNotification = {
  id: number;
  kind: NotificationKind;
  /** invitation: invited/accepted/rejected · member: joined/left/owner */
  action: string;
  actorName: string;
  subject: string;
  refId: number | null;
  readAt: string | null;
  createdAt: string;
};

export const listNotifications = () =>
  request<{ items: AppNotification[]; unread: number }>("/api/notifications?limit=100");

export const markNotificationsRead = () => request<void>("/api/notifications/read", { method: "POST" });

export const clearNotifications = () => request<void>("/api/notifications", { method: "DELETE" });

// ---------- ลำดับ/การซ่อน layer ของตัวเอง (ทุกคนใน group ทำได้ ไม่ใช่แค่เจ้าของ) ----------
export const layerPrefsApi = {
  list: () => request<LayerPref[]>("/api/layer-preferences"),
  /** แทนทั้งชุด (ลำดับใน array = บนสุดลงล่าง); keepalive = ยังส่งได้ตอนปิดหน้า */
  save: (items: LayerPref[], keepalive = false) =>
    request<LayerPref[]>("/api/layer-preferences", { ...json("PUT", { items }), keepalive }),
};
