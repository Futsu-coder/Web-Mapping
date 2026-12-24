import { createClient } from '@supabase/supabase-js'
import { Elysia, status } from 'elysia'
import { eq } from 'drizzle-orm'
import { db } from './db'
import { groups, profiles } from './db/schema'
import { decodeJwt, errors as joseErrors } from 'jose'
import { isOrycaIssuer, verifyOrycaAccessToken } from './orycaToken'
import { traced } from './telemetry'
import { SpanKind } from '@opentelemetry/api'

// secret key (service role) ข้ามทุก RLS — ใช้เฉพาะฝั่ง API ห้ามส่งไปหน้าเว็บ
const url = process.env.SUPABASE_URL
const serviceKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY

export const supabaseAdmin =
  url && serviceKey
    ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null

if (!supabaseAdmin) {
  console.warn('SUPABASE_URL / SUPABASE_SECRET_KEY is not set — login และ API ที่ต้อง login จะใช้ไม่ได้')
}

export type CurrentUser = {
  id: string
  userNo: number
  username: string
  groupId: number
  /** เจ้าของ group = แอดมินของ group */
  isGroupOwner: boolean
}

/** โหลดข้อมูลผู้ใช้ปัจจุบันจาก database (เรียกซ้ำหลังย้าย group ได้) */
export async function loadUser(id: string): Promise<CurrentUser | null> {
  // span ตาม OTel semconv database: ชื่อ "{db.operation.name} {target}", kind CLIENT
  const dbSpan = {
    kind: SpanKind.CLIENT,
    attributes: { 'db.system.name': 'postgresql', 'db.operation.name': 'SELECT', 'db.collection.name': 'profiles' }
  }
  const [row] = await traced('SELECT profiles', dbSpan, () =>
    db
      .select({
        id: profiles.id,
        userNo: profiles.userNo,
        username: profiles.username,
        groupId: profiles.groupId,
        groupOwnerId: groups.ownerId
      })
      .from(profiles)
      .innerJoin(groups, eq(groups.id, profiles.groupId))
      .where(eq(profiles.id, id))
  )
  if (!row) return null
  const { groupOwnerId, ...user } = row
  return { ...user, isGroupOwner: groupOwnerId === row.id }
}

const unauthorized = (detail = 'ต้องเข้าสู่ระบบก่อน') => status(401, { detail })

/** id บัญชีจาก access token ของ Supabase (login ด้วยชื่อผู้ใช้ + รหัสผ่าน หรือเรียก API ตรง) */
async function supabaseUserId(token: string) {
  if (!supabaseAdmin) throw status(503, { detail: 'ยังไม่ได้ตั้งค่า Supabase บน server' })
  // getClaims ตรวจลายเซ็น JWT (แบบ asymmetric ตรวจในเครื่องด้วย JWKS, แบบเก่าถาม Supabase)
  // span ของเราเอง (ไม่มี semconv สำหรับขั้นนี้) แยกเวลาตรวจ token ออกจากเวลา query DB
  const { data, error } = await traced('auth.getClaims', {}, () => supabaseAdmin.auth.getClaims(token))
  const userId = data?.claims.sub
  if (error || !userId) throw unauthorized('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่')
  return userId
}

/** id บัญชีจาก access token ของ ORYCA — มาทาง ORYCA Gateway (ส่ง Authorization ต่อให้) หรือเรียกตรงตอน PATCH */
async function orycaUserId(token: string) {
  try {
    const userId = await traced('auth.verifyOryca', {}, () => verifyOrycaAccessToken(token))
    if (!userId) throw unauthorized('บัญชี ORYCA นี้ยังไม่ได้เข้าสู่ระบบในแอป กรุณา Login with ORYCA ก่อน')
    return userId
  } catch (e) {
    if (e instanceof joseErrors.JOSEError) throw unauthorized('token ของ ORYCA ไม่ถูกต้องหรือหมดอายุ')
    throw e // Discovery / JWKS โหลดไม่ได้ → 500
  }
}

/**
 * ตรวจ `Authorization: Bearer <token>` แล้วใส่ `user` ให้ทุก route ที่ใช้ plugin นี้ — รับ token 2 แบบ ดูจาก iss:
 * - access_token ของ ORYCA (request ที่ผ่าน ORYCA Gateway) → ตรวจด้วย JWKS ของ ORYCA → หาบัญชีจาก sub (oryca_identities)
 * - access token ของ Supabase (บัญชีชื่อผู้ใช้ + รหัสผ่าน)
 * ไม่มี token / token ผิดหรือหมดอายุ / ยังไม่มี profile → 401
 */
export const auth = new Elysia({ name: 'auth' }).derive({ as: 'scoped' }, async ({ headers }) => {
  const token = headers.authorization?.match(/^Bearer (.+)$/)?.[1]
  if (!token) throw unauthorized()

  let iss: string | undefined
  try {
    iss = decodeJwt(token).iss // แค่อ่าน ยังไม่ได้ตรวจลายเซ็น — ใช้เลือกว่าจะตรวจแบบไหน
  } catch {
    throw unauthorized('token ไม่ถูกต้อง')
  }
  const userId = (await isOrycaIssuer(iss)) ? await orycaUserId(token) : await supabaseUserId(token)

  const user = await loadUser(userId)
  if (!user) throw unauthorized('ไม่พบบัญชีผู้ใช้')
  return { user }
})

/** error จาก postgres: ค่าซ้ำกับ unique constraint */
export const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } }
  return err.code === '23505' || err.cause?.code === '23505'
}
