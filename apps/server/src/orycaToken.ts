import { and, eq } from 'drizzle-orm'
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose'
import { db } from './db'
import { orycaIdentities, profiles } from './db/schema'

// ของที่ใช้ร่วมกันระหว่าง login (routes/oryca.ts ตรวจ id_token) และ plugin auth (ตรวจ access_token ที่ Gateway ส่งต่อมา)
// ค่าเหล่านี้ไม่ใช่ความลับ (ชื่อเดียวกับที่ vite.config.ts ส่งให้หน้าเว็บ)
export const discoveryUrl = process.env.ORYCA_DISCOVERY_URL?.trim()
export const clientId = process.env.ORYCA_CLIENT_ID?.trim()
const issuerEnv = process.env.ORYCA_ISSUER?.trim()
// aud ที่ต้องมีใน access_token (ไม่ตั้ง = ไม่ตรวจ aud) — ดูค่าจริงจาก claim "aud" ของ access_token แล้วใส่ใน .env
const accessAudience = process.env.ORYCA_ACCESS_TOKEN_AUDIENCE?.trim()

export const orycaConfigured = Boolean(discoveryUrl && clientId)

type Verifier = { issuer: string; jwks: ReturnType<typeof createRemoteJWKSet> }
let verifier: Promise<Verifier> | null = null

/** อ่าน Discovery ครั้งแรกแล้วจำไว้ (โหลดพัง → ล้าง ให้ request ถัดไปลองใหม่) — createRemoteJWKSet cache กุญแจเอง */
export function getVerifier(): Promise<Verifier> {
  verifier ??= (async () => {
    const res = await fetch(discoveryUrl!)
    if (!res.ok) throw new Error(`โหลด Discovery ของ ORYCA ไม่ได้ (${res.status})`)
    const meta = (await res.json()) as { issuer?: string; jwks_uri?: string }
    if (!meta.jwks_uri || !meta.issuer) throw new Error('Discovery ของ ORYCA ไม่มี issuer / jwks_uri')
    return { issuer: issuerEnv || meta.issuer, jwks: createRemoteJWKSet(new URL(meta.jwks_uri)) }
  })().catch((e) => {
    verifier = null
    throw e
  })
  return verifier
}

/** บัญชีของเราที่ผูกกับ (issuer, sub) ของ ORYCA — ยังไม่เคย login ผ่าน ORYCA = null */
export const findIdentity = async (issuer: string, sub: string) => {
  const [row] = await db
    .select({ userId: orycaIdentities.userId, username: profiles.username })
    .from(orycaIdentities)
    .innerJoin(profiles, eq(profiles.id, orycaIdentities.userId))
    .where(and(eq(orycaIdentities.issuer, issuer), eq(orycaIdentities.sub, sub)))
  return row ?? null
}

/** token นี้ออกโดย ORYCA ไหม (ดูจาก iss) — ยังไม่ได้ตั้งค่า / Discovery โหลดไม่ได้ = false */
export async function isOrycaIssuer(iss: string | undefined) {
  if (!iss || !orycaConfigured) return false
  try {
    return iss === (await getVerifier()).issuer
  } catch {
    return false
  }
}

/**
 * ตรวจ access_token ของ ORYCA แบบ resource server ทั่วไป: ลายเซ็น (JWKS) + iss + exp (+ aud ถ้าตั้งไว้)
 * → คืน id บัญชีของเรา / null = token ถูกต้องแต่ยังไม่มีบัญชีในแอป (ต้อง Login with ORYCA ก่อน 1 ครั้ง)
 * token ผิด / หมดอายุ → jose โยน JOSEError
 */
export async function verifyOrycaAccessToken(token: string): Promise<string | null> {
  const { issuer, jwks } = await getVerifier()
  const { payload } = await jwtVerify<JWTPayload>(token, jwks, {
    issuer,
    ...(accessAudience ? { audience: accessAudience } : {})
  })
  if (!payload.sub) return null
  return (await findIdentity(issuer, payload.sub))?.userId ?? null
}
