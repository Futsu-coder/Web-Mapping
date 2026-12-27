import { UserManager } from "oidc-client-ts";

// ตัวจัดการ token ของ ORYCA แยกไฟล์ไว้ให้ api.ts ใช้ได้ (lib/oryca.ts import api.ts อยู่แล้ว → กัน import วน)
// ค่ามาจาก .env (ORYCA_*) ผ่าน vite.config.ts — ไม่มีความลับ (Public client ไม่มี secret)
const discoveryUrl = import.meta.env.VITE_ORYCA_DISCOVERY_URL as string | undefined;
const issuer = import.meta.env.VITE_ORYCA_ISSUER as string | undefined;
const clientId = import.meta.env.VITE_ORYCA_CLIENT_ID as string | undefined;

/** path ที่ลงทะเบียนเป็น redirect URI ใน ORYCA Console (main.tsx เช็ก path นี้) */
export const CALLBACK_PATH = "/auth/callback";

/**
 * null = ยังไม่ได้ตั้งค่า (ปุ่ม Login with ORYCA ไม่แสดง)
 * token เก็บใน sessionStorage (ค่าเริ่มต้น — แยกต่อแถบ) ใช้เรียก ORYCA Gateway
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
      })
    : null;

/**
 * token ของ ORYCA ในแถบนี้
 * - `none`: ไม่มี ORYCA user (login แบบรหัสผ่าน / แถบใหม่ / ยังไม่ตั้งค่า)
 * - `expired`: login ด้วย ORYCA แต่ access_token หมดอายุแล้ว
 * - `ok`: ใช้ได้
 */
export type OrycaToken = { state: "none" } | { state: "expired" } | { state: "ok"; token: string };

export async function orycaAccessToken(): Promise<OrycaToken> {
  const user = await oryca?.getUser().catch(() => null);
  if (!user) return { state: "none" };
  return user.expired ? { state: "expired" } : { state: "ok", token: user.access_token };
}

/** ต่ออายุ access_token ด้วย refresh_token (ใช้ตอน Gateway ตอบ 401) — ไม่สำเร็จ → null */
export async function renewOrycaToken(): Promise<string | null> {
  const user = await oryca?.signinSilent().catch(() => null);
  return user?.access_token ?? null;
}
