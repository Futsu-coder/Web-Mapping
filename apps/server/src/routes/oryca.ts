import { Elysia, t } from 'elysia'
import { and, eq } from 'drizzle-orm'
import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTPayload } from 'jose'
import { db } from '../db'
import { groups, orycaIdentities, profiles } from '../db/schema'
import { isUniqueViolation, supabaseAdmin } from '../auth'
import { emailOf, isValidUsername } from '../../../shared/auth'

// Login ผ่าน ORYCA (ทาง A): เว็บได้ id_token จาก ORYCA (Public client + PKCE) แล้วส่งมาที่นี่ครั้งเดียว
// → ตรวจลายเซ็นด้วย JWKS ของ ORYCA → หา/สร้างบัญชีของเราจาก sub → ออก token_hash ให้เว็บแลกเป็น Supabase session
// หลังจากนั้นระบบเดิม (API / RLS / Realtime) ใช้ Supabase session เหมือน login ปกติ ไม่ต้องแก้อะไร
// ค่าเหล่านี้ไม่ใช่ความลับ (ชื่อเดียวกับที่ vite.config.ts ส่งให้หน้าเว็บ)
const discoveryUrl = process.env.ORYCA_DISCOVERY_URL?.trim()
const clientId = process.env.ORYCA_CLIENT_ID?.trim()
const issuerEnv = process.env.ORYCA_ISSUER?.trim()

type Verifier = { issuer: string; jwks: ReturnType<typeof createRemoteJWKSet> }
let verifier: Promise<Verifier> | null = null

/** อ่าน Discovery ครั้งแรกแล้วจำไว้ (โหลดพัง → ล้าง ให้ request ถัดไปลองใหม่) — createRemoteJWKSet cache กุญแจเอง */
function getVerifier(): Promise<Verifier> {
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

type OrycaClaims = JWTPayload & { preferred_username?: string; email?: string; name?: string }

/**
 * ตั้งชื่อผู้ใช้จากข้อมูลใน ORYCA ให้ผ่านกติกาเดิม (a-z 0-9 _ ยาว 3–20, ห้ามเป็นตัวเลขล้วน)
 * ไม่ได้ / ไม่พอ → "oryca_user"; รอบถัดไป (ชื่อซ้ำ) ต่อท้ายเลขสุ่ม 4 หลัก
 */
function usernameCandidate(claims: OrycaClaims, attempt: number) {
  const raw = claims.preferred_username || claims.email?.split('@')[0] || claims.name || ''
  let base = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 15)
  if (!isValidUsername(base)) base = 'oryca_user'
  if (attempt === 0) return base
  return `${base}_${Math.floor(1000 + Math.random() * 9000)}`
}

const findIdentity = async (issuer: string, sub: string) => {
  const [row] = await db
    .select({ userId: orycaIdentities.userId, username: profiles.username })
    .from(orycaIdentities)
    .innerJoin(profiles, eq(profiles.id, orycaIdentities.userId))
    .where(and(eq(orycaIdentities.issuer, issuer), eq(orycaIdentities.sub, sub)))
  return row ?? null
}

/** login ครั้งแรก: สร้างบัญชี Supabase (ไม่มีรหัสผ่าน — เข้าได้ทาง ORYCA เท่านั้น) + group + profile + จับคู่ sub */
async function createAccount(issuer: string, claims: OrycaClaims & { sub: string }) {
  const admin = supabaseAdmin!
  for (let attempt = 0; attempt < 8; attempt++) {
    const username = usernameCandidate(claims, attempt)
    const { data, error } = await admin.auth.admin.createUser({
      email: emailOf(username),
      email_confirm: true,
      user_metadata: { username, oryca_sub: claims.sub }
    })
    if (error?.code === 'email_exists') continue // ชื่อนี้มีคนใช้แล้ว → ลองชื่อถัดไป
    if (error || !data.user) throw new Error(error?.message ?? 'สร้างบัญชีไม่สำเร็จ')
    const id = data.user.id

    try {
      await db.transaction(async (tx) => {
        const [group] = await tx
          .insert(groups)
          .values({ name: `กลุ่มของ ${username}`, ownerId: id })
          .returning({ id: groups.id })
        await tx.insert(profiles).values({ id, username, groupId: group.id })
        await tx.insert(orycaIdentities).values({ issuer, sub: claims.sub, userId: id })
      })
      return { userId: id, username }
    } catch (e) {
      await admin.auth.admin.deleteUser(id) // ไม่ให้มีบัญชีที่ไม่มี profile ค้างอยู่
      if (!isUniqueViolation(e)) throw e
      // กด login พร้อมกัน 2 แถบ → อีกแถบสร้างให้แล้ว ใช้บัญชีนั้น / ไม่งั้นแปลว่าชื่อซ้ำ ลองชื่อถัดไป
      const existing = await findIdentity(issuer, claims.sub)
      if (existing) return existing
    }
  }
  throw new Error('ตั้งชื่อผู้ใช้ไม่สำเร็จ กรุณาลองใหม่')
}

export const orycaRoutes = new Elysia({ prefix: '/auth', tags: ['auth'] }).post(
  '/oryca',
  async ({ body, status }) => {
    if (!supabaseAdmin) return status(503, { detail: 'ยังไม่ได้ตั้งค่า Supabase บน server' })
    if (!discoveryUrl || !clientId) return status(503, { detail: 'ยังไม่ได้ตั้งค่า ORYCA บน server' })

    let issuer: string
    let claims: OrycaClaims
    try {
      const v = await getVerifier()
      issuer = v.issuer
      // ตรวจลายเซ็น + issuer + audience (= client ของเรา) + อายุ; maxTokenAge กันเอา id_token เก่าที่หลุดมาใช้ซ้ำ
      ;({ payload: claims } = await jwtVerify<OrycaClaims>(body.id_token, v.jwks, {
        issuer,
        audience: clientId,
        maxTokenAge: '10 minutes'
      }))
    } catch (e) {
      if (e instanceof joseErrors.JOSEError) return status(401, { detail: 'token ของ ORYCA ไม่ถูกต้องหรือหมดอายุ กรุณาเข้าสู่ระบบใหม่' })
      throw e // Discovery / JWKS โหลดไม่ได้ → 500
    }
    const sub = claims.sub
    if (!sub) return status(401, { detail: 'token ของ ORYCA ไม่มี sub' })

    const account = (await findIdentity(issuer, sub)) ?? (await createAccount(issuer, { ...claims, sub }))

    // magic link แบบไม่ส่งอีเมล: ได้ token_hash ใช้ครั้งเดียว อายุสั้น → เว็บเรียก supabase.auth.verifyOtp เองแล้วได้ session
    const { data: user } = await supabaseAdmin.auth.admin.getUserById(account.userId)
    const email = user.user?.email
    if (!email) return status(500, { detail: 'ไม่พบอีเมลภายในของบัญชีนี้' })
    const { data, error } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email })
    if (error || !data.properties?.hashed_token) {
      return status(500, { detail: error?.message ?? 'ออก session ไม่สำเร็จ' })
    }
    return { token_hash: data.properties.hashed_token, username: account.username }
  },
  { body: t.Object({ id_token: t.String({ minLength: 1, maxLength: 8192 }) }) }
)
