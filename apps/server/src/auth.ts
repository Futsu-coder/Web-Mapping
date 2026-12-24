import { createClient } from '@supabase/supabase-js'
import { Elysia, status } from 'elysia'
import { eq } from 'drizzle-orm'
import { db } from './db'
import { groups, profiles } from './db/schema'
import { NOT_CONFIGURED, verifyGatewayToken } from './gatewayToken'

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
  const [row] = await db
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
  if (!row) return null
  const { groupOwnerId, ...user } = row
  return { ...user, isGroupOwner: groupOwnerId === row.id }
}

const unauthorized = (detail = 'ต้องเข้าสู่ระบบก่อน') => status(401, { detail })

/** user id จาก access token ของ Supabase (เรียกตรง) */
async function supabaseUserId(token: string) {
  if (!supabaseAdmin) throw status(503, { detail: 'ยังไม่ได้ตั้งค่า Supabase บน server' })
  // getClaims ตรวจลายเซ็น JWT (แบบ asymmetric ตรวจในเครื่องด้วย JWKS, แบบเก่าถาม Supabase)
  const { data, error } = await supabaseAdmin.auth.getClaims(token)
  const userId = data?.claims.sub
  if (error || !userId) throw unauthorized('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่')
  return userId
}

/** user id จาก token ของเราใน ?token= (เรียกผ่าน ORYCA Gateway — Gateway ไม่ส่ง Authorization ต่อ) */
async function gatewayUserId(token: string) {
  const result = await verifyGatewayToken(token)
  if ('error' in result) throw result.error === NOT_CONFIGURED ? status(503, { detail: result.error }) : unauthorized(result.error)
  return result.sub
}

/**
 * ระบุตัวผู้ใช้แล้วใส่ `user` ให้ทุก route ที่ใช้ plugin นี้ — 2 ทาง:
 * - เรียกตรง: `Authorization: Bearer <access token ของ Supabase>`
 * - ผ่าน ORYCA Gateway: `?token=<token จาก POST /api/gateway-token>`
 * ไม่มี token / token หมดอายุ / ยังไม่มี profile → 401
 */
export const auth = new Elysia({ name: 'auth' }).derive({ as: 'scoped' }, async ({ headers, request }) => {
  const bearer = headers.authorization?.match(/^Bearer (.+)$/)?.[1]
  // อ่านจาก URL ตรงๆ ไม่ผ่าน query schema ของแต่ละ route (route ไม่ต้องประกาศ token เอง)
  const queryToken = bearer ? null : new URL(request.url).searchParams.get('token')
  if (!bearer && !queryToken) throw unauthorized()

  const userId = bearer ? await supabaseUserId(bearer) : await gatewayUserId(queryToken!)
  // โหลดบัญชีใหม่ทุกครั้ง: ย้าย group / ถูกลบบัญชีหลังออก token → เห็นตามสถานะล่าสุด
  const user = await loadUser(userId)
  if (!user) throw unauthorized('ไม่พบบัญชีผู้ใช้')
  return { user }
})

/** error จาก postgres: ค่าซ้ำกับ unique constraint */
export const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } }
  return err.code === '23505' || err.cause?.code === '23505'
}
