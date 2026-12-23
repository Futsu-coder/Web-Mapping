import { Elysia, t } from 'elysia'
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose'
import { auth, loadUser } from '../auth'
import { GeomType } from '../validation'
import { listFeatureCollection } from './features'

// เรียกข้อมูลของเราผ่าน ORYCA Gateway
// Gateway ไม่ส่ง header Authorization ของผู้ใช้ต่อให้ upstream แต่ส่ง query ต่อให้ → ใส่ token ไว้ใน URL (?token=)
// ไม่ใช้ access_token ของ Supabase ตรงๆ เพราะ URL ถูกบันทึกลง log ของ Gateway / Vercel ได้
// → ออก token ของเราเองที่ "อายุสั้น + อ่านได้อย่างเดียว + ใช้ได้กับ route นี้เท่านั้น" หลุดไปก็เสียหายน้อย
//   1. เว็บ POST /api/gateway-token (ตรงมาที่เรา ใช้ token ของ Supabase เหมือน API อื่น)
//   2. เว็บเรียก Gateway พร้อม ?token=... → Gateway ส่งต่อมาที่ GET /api/gateway/features?token=...
// ความลับใช้เซ็น token อยู่ใน env GATEWAY_TOKEN_SECRET (เฉพาะ server ห้ามขึ้น git / ห้ามส่งไปหน้าเว็บ)
const secretText = process.env.GATEWAY_TOKEN_SECRET?.trim()
const secret = secretText && secretText.length >= 32 ? new TextEncoder().encode(secretText) : null
if (secretText && !secret) console.warn('GATEWAY_TOKEN_SECRET สั้นเกินไป (ต้องยาวอย่างน้อย 32 ตัวอักษร) — ปิดการเรียกผ่าน Gateway')

const ISSUER = 'web-mapping'
const AUDIENCE = 'oryca-gateway'
const SCOPE = 'features:read'
const TTL_SECONDS = 5 * 60

const notConfigured = { detail: 'ยังไม่ได้ตั้งค่า GATEWAY_TOKEN_SECRET บน server' }

export const gatewayRoutes = new Elysia({ tags: ['gateway'] })
  // ไม่ใช้ plugin auth: ผู้เรียกคือ Gateway ซึ่งไม่ส่ง Authorization มา → ตรวจ token จาก query แทน
  .get(
    '/gateway/features',
    async ({ query, status }) => {
      if (!secret) return status(503, notConfigured)
      if (!query.token) return status(401, { detail: 'ต้องแนบ token (?token=) ที่ได้จาก POST /api/gateway-token' })
      let sub: string | undefined
      try {
        // ตรวจลายเซ็น + ผู้ออก + ผู้รับ + อายุ (exp) + scope — algorithms ล็อกไว้ กันคนเปลี่ยน alg ใน header
        const { payload } = await jwtVerify(query.token, secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] })
        if (payload.scope !== SCOPE) return status(403, { detail: 'token นี้ใช้กับข้อมูลนี้ไม่ได้' })
        sub = payload.sub
      } catch (e) {
        if (e instanceof joseErrors.JWTExpired) return status(401, { detail: 'token หมดอายุ กรุณาขอใหม่' })
        if (e instanceof joseErrors.JOSEError) return status(401, { detail: 'token ไม่ถูกต้อง' })
        throw e
      }
      if (!sub) return status(401, { detail: 'token ไม่ถูกต้อง' })

      // โหลดบัญชีใหม่ทุกครั้ง: ย้าย group / ถูกลบบัญชีหลังออก token → เห็นตามสถานะล่าสุด
      const user = await loadUser(sub)
      if (!user) return status(401, { detail: 'ไม่พบบัญชีผู้ใช้' })
      return listFeatureCollection(user, query.type)
    },
    { query: t.Object({ token: t.Optional(t.String({ maxLength: 2048 })), type: t.Optional(GeomType) }) }
  )

  .use(auth)
  // ออก token สำหรับแนบไปกับ request ที่ผ่าน Gateway (ต้อง login)
  .post('/gateway-token', async ({ user, status }) => {
    if (!secret) return status(503, notConfigured)
    const token = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${TTL_SECONDS}s`)
      .sign(secret)
    return { token, expires_in: TTL_SECONDS }
  })
