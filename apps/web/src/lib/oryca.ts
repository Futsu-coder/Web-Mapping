import { UserManager } from "oidc-client-ts";
import { loginWithOryca as exchange } from "../api";
import { markActive } from "./idleLogout";
import { supabase } from "./supabase";

// Login ผ่าน ORYCA: Public client + Authorization Code + PKCE (oidc-client-ts ทำ PKCE / state / nonce ให้)
// ค่ามาจาก .env (ORYCA_*) ผ่าน vite.config.ts — ไม่มีความลับ (Public client ไม่มี secret)
const discoveryUrl = import.meta.env.VITE_ORYCA_DISCOVERY_URL as string | undefined;
const issuer = import.meta.env.VITE_ORYCA_ISSUER as string | undefined;
const clientId = import.meta.env.VITE_ORYCA_CLIENT_ID as string | undefined;

/** path ที่ลงทะเบียนเป็น redirect URI ใน ORYCA Console (main.tsx เช็ก path นี้) */
export const CALLBACK_PATH = "/auth/callback";

/**
 * ตัวจัดการ token ของ ORYCA — null = ยังไม่ได้ตั้งค่า (ปุ่ม Login with ORYCA ไม่แสดง)
 * token เก็บใน sessionStorage (ค่าเริ่มต้น) ไว้เรียก ORYCA Gateway ในเฟส 3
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

type ReturnState = { returnTo?: string };

/** ไปหน้า login ของ ORYCA (ผู้ใช้กรอกรหัสที่หน้า ORYCA เท่านั้น) แล้วกลับมาที่ /auth/callback */
export async function startOrycaLogin() {
  if (!oryca) throw new Error("ยังไม่ได้ตั้งค่า ORYCA (ORYCA_DISCOVERY_URL / ORYCA_CLIENT_ID)");
  const returnTo = window.location.pathname + window.location.search;
  await oryca.signinRedirect({ state: { returnTo } satisfies ReturnState });
}

// StrictMode เรียก effect 2 รอบ แต่ code แลกได้ครั้งเดียว → ใช้ promise เดียวกันทั้งหน้า
let pending: Promise<string> | null = null;

/**
 * หน้า /auth/callback: แลก code เป็น token ของ ORYCA → ส่ง id_token ให้ server ตรวจ
 * → ได้ token_hash มาแลกเป็น Supabase session → คืน path ที่จะกลับไป
 */
export function finishOrycaLogin(): Promise<string> {
  pending ??= (async () => {
    if (!oryca || !supabase) throw new Error("ยังไม่ได้ตั้งค่า ORYCA / Supabase");
    const user = await oryca.signinRedirectCallback();
    if (!user.id_token) throw new Error("ORYCA ไม่ได้ส่ง id_token กลับมา (ตรวจ scope openid ใน Console)");

    const { token_hash } = await exchange(user.id_token);
    // ต้องตั้งก่อน login สำเร็จ ไม่งั้นเวลาของบัญชีที่ logout ไปนานแล้วจะทำให้หลุดทันที (เหมือน AuthDialog)
    markActive();
    const { error } = await supabase.auth.verifyOtp({ token_hash, type: "magiclink" });
    if (error) throw new Error(`เข้าสู่ระบบไม่สำเร็จ: ${error.message}`);

    const returnTo = (user.state as ReturnState | undefined)?.returnTo;
    // กันพาไปเว็บอื่น: รับเฉพาะ path ภายในเว็บเรา
    return returnTo?.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
  })();
  return pending;
}

/** logout ฝั่งเรา: ลบ token ของ ORYCA ที่เก็บไว้ (ยังไม่ไป end_session ของ ORYCA — รอลงทะเบียน post-logout URI) */
export async function clearOrycaSession() {
  await oryca?.removeUser().catch(() => undefined);
}
