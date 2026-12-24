import { UserManager, WebStorageStateStore } from "oidc-client-ts";

// ตัวจัดการ token ของ ORYCA (แยกจาก lib/oryca.ts เพื่อให้ api.ts ใช้ได้โดยไม่ import วนกัน)
// ค่ามาจาก .env (ORYCA_*) ผ่าน vite.config.ts — ไม่มีความลับ (Public client ไม่มี secret)
const discoveryUrl = import.meta.env.VITE_ORYCA_DISCOVERY_URL as string | undefined;
const issuer = import.meta.env.VITE_ORYCA_ISSUER as string | undefined;
const clientId = import.meta.env.VITE_ORYCA_CLIENT_ID as string | undefined;

/** path ที่ลงทะเบียนเป็น redirect URI ใน ORYCA Console (main.tsx เช็ก path นี้) */
export const CALLBACK_PATH = "/auth/callback";

/**
 * null = ยังไม่ได้ตั้งค่า (ปุ่ม Login with ORYCA ไม่แสดง)
 * token เก็บใน localStorage (เหมือน session ของ Supabase) → เปิดแถบใหม่ก็ยังเรียก API ผ่าน Gateway ได้
 * access_token อายุ 15 นาที → automaticSilentRenew ใช้ refresh_token (scope offline_access) ต่ออายุให้เอง
 */
export const oryca =
  discoveryUrl && clientId
    ? new UserManager({
        authority: issuer || new URL(discoveryUrl).origin,
        metadataUrl: discoveryUrl,
        client_id: clientId,
        redirect_uri: `${window.location.origin}${CALLBACK_PATH}`,
        response_type: "code",
        scope: "openid profile offline_access",
        automaticSilentRenew: true,
        userStore: new WebStorageStateStore({ store: window.localStorage }),
      })
    : null;

/**
 * access_token ของ ORYCA ที่ใช้ได้ตอนนี้ — ต้องเป็นของบัญชีเดียวกับที่ login อยู่ (`orycaSub` = oryca_sub ใน user_metadata ของ Supabase)
 * กันกรณี login ด้วยรหัสผ่านเป็นอีกบัญชีแต่ token ของ ORYCA เก่ายังค้างในเครื่อง
 * หมดอายุ → ต่ออายุด้วย refresh_token ก่อน; ไม่มี / ต่อไม่ได้ → null
 */
export async function orycaAccessToken(orycaSub: string, forceRenew = false): Promise<string | null> {
  if (!oryca) return null;
  let user = await oryca.getUser();
  if (!user || user.profile.sub !== orycaSub) return null;
  if (forceRenew || user.expired) user = await oryca.signinSilent().catch(() => null);
  return user && !user.expired ? user.access_token : null;
}
