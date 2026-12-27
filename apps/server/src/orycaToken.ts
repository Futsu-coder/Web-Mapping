import { and, eq } from 'drizzle-orm'
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTPayload } from 'jose'
import { db } from './db'
import { orycaIdentities, profiles } from './db/schema'

// ตรวจ token ของ ORYCA — ใช้ร่วมกัน 2 ที่:
// - routes/oryca.ts: id_token ครั้งเดียวตอน login
// - auth.ts: access_token ทุก request ที่มาทาง ORYCA Gateway (Gateway ส่ง Authorization เดิมต่อมาให้)
// ค่าเหล่านี้ไม่ใช่ความลับ (ชื่อเดียวกับที่ vite.config.ts ส่งให้หน้าเว็บ)
export const discoveryUrl = process.env.ORYCA_DISCOVERY_URL?.trim()
export const clientId = process.env.ORYCA_CLIENT_ID?.trim()
const issuerEnv = process.env.ORYCA_ISSUER?.trim()
// aud ของ access_token อาจไม่ใช่ client_id (ต่างจาก id_token) — ตั้งเมื่อรู้ค่าจริงแล้ว, ไม่ตั้ง = ไม่ตรวจ aud
const accessTokenAudience = process.env.ORYCA_ACCESS_TOKEN_AUDIENCE?.trim()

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

/**
 * อ่าน iss ใน JWT โดย**ยังไม่ตรวจลายเซ็น** — ใช้แค่เลือกว่าจะตรวจด้วยวิธีไหน (ปลอม iss มาก็ไม่ผ่านขั้นตรวจลายเซ็นอยู่ดี)
 * ไม่ใช่ JWT → undefined
 */
export function peekIssuer(token: string): string | undefined {
  try {
    return decodeJwt(token).iss
  } catch {
    return undefined
  }
}

/** ตรวจ access_token ของ ORYCA: ลายเซ็น + iss + exp (+ aud ถ้าตั้ง env) → issuer, sub — ไม่ผ่าน = JOSEError */
export async function verifyAccessToken(token: string): Promise<{ issuer: string; sub: string | undefined }> {
  const v = await getVerifier()
  const { payload } = await jwtVerify<JWTPayload>(token, v.jwks, {
    issuer: v.issuer,
    ...(accessTokenAudience ? { audience: accessTokenAudience } : {})
  })
  return { issuer: v.issuer, sub: payload.sub }
}

/** บัญชีของเราที่ผูกกับ sub ของ ORYCA (ตาราง oryca_identities) */
export const findIdentity = async (issuer: string, sub: string) => {
  const [row] = await db
    .select({ userId: orycaIdentities.userId, username: profiles.username })
    .from(orycaIdentities)
    .innerJoin(profiles, eq(profiles.id, orycaIdentities.userId))
    .where(and(eq(orycaIdentities.issuer, issuer), eq(orycaIdentities.sub, sub)))
  return row ?? null
}
