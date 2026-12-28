import { createClient } from '@supabase/supabase-js'
import { Elysia, status } from 'elysia'
import { eq } from 'drizzle-orm'
import { errors as joseErrors } from 'jose'
import { findIdentity, getVerifier, orycaConfigured, peekIssuer, verifyAccessToken } from './orycaToken'
import { db } from './db'
import { groups, profiles } from './db/schema'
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

const supabaseIssuer = url ? `${url.replace(/\/+$/, '')}/auth/v1` : undefined

/** access_token ของ ORYCA (มาทาง ORYCA Gateway) → บัญชีของเราผ่าน sub (oryca_identities) */
async function userFromOryca(token: string): Promise<CurrentUser> {
  let identity: { issuer: string; sub: string | undefined }
  try {
    identity = await traced('auth.verifyOryca', {}, () => verifyAccessToken(token))
  } catch (e) {
    if (e instanceof joseErrors.JOSEError) throw unauthorized('token ของ ORYCA ไม่ถูกต้องหรือหมดอายุ กรุณาเข้าสู่ระบบใหม่')
    throw e // Discovery / JWKS โหลดไม่ได้ → 500
  }
  if (!identity.sub) throw unauthorized('token ของ ORYCA ไม่มี sub')
  // บัญชีถูกสร้างตอน POST /api/auth/oryca (login) — ที่นี่หาอย่างเดียว ไม่สร้างให้
  const row = await findIdentity(identity.issuer, identity.sub)
  const user = row && (await loadUser(row.userId))
  if (!user) throw unauthorized('ไม่พบบัญชีผู้ใช้')
  return user
}

/**
 * ตรวจ `Authorization: Bearer <token>` แล้วใส่ `user` ให้ทุก route ที่ใช้ plugin นี้ — รับ 2 แบบ เลือกจาก iss:
 * - access_token ของ ORYCA: มาทาง ORYCA Gateway (เปิด "ยืนยันตัวตนด้วย Token" → Gateway ส่ง Authorization เดิมต่อมา)
 * - access_token ของ Supabase: เรียก /api ตรง (PATCH, API ที่ยังไม่ผ่าน Gateway, login แบบรหัสผ่าน)
 * ไม่มี token / token หมดอายุ / ยังไม่มี profile → 401
 */
export const auth = new Elysia({ name: 'auth' }).derive({ as: 'scoped' }, async ({ headers }) => {
  const token = headers.authorization?.match(/^Bearer (.+)$/)?.[1]
  if (!token) throw unauthorized()

  // เทียบกับ issuer ของ ORYCA จริง (Discovery, cache ไว้) — ไม่ตรงทั้งคู่ → ทางเดิมของ Supabase
  const iss = peekIssuer(token)
  if (orycaConfigured && iss && iss !== supabaseIssuer && iss === (await getVerifier()).issuer) {
    return { user: await userFromOryca(token) }
  }

  if (!supabaseAdmin) throw status(503, { detail: 'ยังไม่ได้ตั้งค่า Supabase บน server' })

  // getClaims ตรวจลายเซ็น JWT (แบบ asymmetric ตรวจในเครื่องด้วย JWKS, แบบเก่าถาม Supabase)
  // span ของเราเอง (ไม่มี semconv สำหรับขั้นนี้) แยกเวลาตรวจ token ออกจากเวลา query DB
  const { data, error } = await traced('auth.getClaims', {}, () => supabaseAdmin.auth.getClaims(token))
  const userId = data?.claims.sub
  if (error || !userId) throw unauthorized('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่')

  const user = await loadUser(userId)
  if (!user) throw unauthorized('ไม่พบบัญชีผู้ใช้')
  return { user }
})

/** error จาก postgres: ค่าซ้ำกับ unique constraint */
export const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } }
  return err.code === '23505' || err.cause?.code === '23505'
}
