import { toStoredProps } from "./lib/featureMeta";
import type { FieldValue, FieldValues, Layer, LayerField, LayerPref, RelatedRecord, RelatedTable } from "./lib/layers";
import { orycaAccessToken } from "./lib/orycaClient";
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

// ---------- เรียก API ผ่าน ORYCA Gateway ----------
// บัญชีที่ login ผ่าน ORYCA: เว็บส่ง access_token ของ ORYCA ไปที่ Gateway → Gateway ตรวจสิทธิ์ + นับโควตา
// แล้วส่งต่อ (พร้อม Authorization เดิม) ให้ API ของเรา ซึ่งตรวจ token เองอีกชั้น (apps/server/src/auth.ts)
// path ใน Gateway = path ของ API ตัด /api ออก เช่น /api/features/3 → <Gateway>/features/3
const GATEWAY = (import.meta.env.VITE_ORYCA_GATEWAY_BASE_URL as string | undefined)?.replace(/\/+$/, "") || null;
// method ที่ Gateway รองรับ — PATCH ไม่มี (405) จึงเรียก API ตรงด้วย token ของ ORYCA ตัวเดิม
const GATEWAY_METHODS = new Set(["GET", "POST", "PUT", "DELETE"]);

type Target = { url: string; token: () => Promise<string | null>; orycaSub?: string };

/** เลือกว่า request นี้ไปทางไหน และใช้ token อะไร */
async function target(url: string, method: string): Promise<Target> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  const orycaSub = session?.user.user_metadata?.oryca_sub as string | undefined;
  // ขั้นตอน login เอง (/api/auth/*) ยังไม่มี token → เรียกตรงเสมอ
  if (!GATEWAY || !orycaSub || url.startsWith("/api/auth/")) return { url, token: accessToken };
  return {
    url: GATEWAY_METHODS.has(method) ? GATEWAY + url.slice("/api".length) : url,
    token: () => orycaAccessToken(orycaSub),
    orycaSub,
  };
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body) headers["Content-Type"] = "application/json";
  const to = await target(url, (init?.method ?? "GET").toUpperCase());
  let token = await to.token();
  if (to.orycaSub && !token) {
    // token ของ ORYCA หมดและต่ออายุไม่ได้ → ต้อง login ใหม่ (ไม่แอบเรียกตรงแทน Gateway)
    void supabase?.auth.signOut();
    throw new Error("เซสชัน ORYCA หมดอายุ กรุณาเข้าสู่ระบบใหม่");
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  let res = await fetch(to.url, { ...init, headers });
  // access_token ของ ORYCA อาจหมดอายุระหว่างทาง → ต่ออายุแล้วลองใหม่ 1 ครั้ง
  if (res.status === 401 && to.orycaSub) {
    token = await orycaAccessToken(to.orycaSub, true);
    if (token) res = await fetch(to.url, { ...init, headers: { ...headers, Authorization: `Bearer ${token}` } });
  }
  if (!res.ok) {
    // token หมดอายุ / บัญชีถูกลบ → ออกจากระบบ (App กลับเป็นโหมดทดลอง)
    if (res.status === 401 && token) void supabase?.auth.signOut();
    // API ตอบ { detail } (ของเรา) หรือ { summary } (validation ของ Elysia); Gateway อาจตอบ { message }
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail ?? body?.summary ?? body?.message ?? `${res.status} ${res.statusText}`);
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

export const listFeatures = () =>
  request<GeoJSON.FeatureCollection>(BASE).then((c) => c.features as ApiFeature[]);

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

export const deleteFeature = (id: number) => request<void>(`${BASE}/${id}`, { method: "DELETE" });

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
