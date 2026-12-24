import { Elysia, t } from 'elysia'
import { auth, loadUser } from '../auth'
import { GATEWAY_TOKEN_TTL, gatewayTokenEnabled, NOT_CONFIGURED, signGatewayToken, verifyGatewayToken } from '../gatewayToken'
import { GeomType } from '../validation'
import { listFeatureCollection } from './features'

// เรียก API ของเราผ่าน ORYCA Gateway (รายละเอียด: docs/gateway-plan.md)
//   1. เว็บ POST /api/gateway-token (ตรงมาที่เรา ใช้ token ของ Supabase เหมือน API อื่น)
//   2. เว็บเรียก Gateway พร้อม ?token=... → Gateway ส่งต่อมาที่ route เดิม (/api/features ฯลฯ)
//      → plugin auth ตรวจ ?token= ให้ (auth.ts) ไม่มี route ซ้ำ
const notConfigured = { detail: NOT_CONFIGURED }

export const gatewayRoutes = new Elysia({ tags: ['gateway'] })
  // ของปุ่ม "แสดงข้อมูลจาก ORYCA" (lib/orycaGateway.ts — Upstream ใน Console ชี้มาที่นี่)
  // ซ้ำกับ GET /api/features?token= แล้ว — เก็บไว้จนกว่าจะตัดสินใจเรื่องปุ่ม
  .get(
    '/gateway/features',
    async ({ query, status }) => {
      if (!gatewayTokenEnabled) return status(503, notConfigured)
      if (!query.token) return status(401, { detail: 'ต้องแนบ token (?token=) ที่ได้จาก POST /api/gateway-token' })
      const result = await verifyGatewayToken(query.token)
      if ('error' in result) return status(401, { detail: result.error })
      const user = await loadUser(result.sub)
      if (!user) return status(401, { detail: 'ไม่พบบัญชีผู้ใช้' })
      return listFeatureCollection(user, query.type)
    },
    { query: t.Object({ token: t.Optional(t.String({ maxLength: 2048 })), type: t.Optional(GeomType) }) }
  )

  .use(auth)
  // ออก token สำหรับแนบไปกับ request ที่ผ่าน Gateway (ต้อง login) — เว็บ cache ไว้ใช้ซ้ำจนใกล้หมดอายุ
  .post('/gateway-token', async ({ user, headers, status }) => {
    if (!gatewayTokenEnabled) return status(503, notConfigured)
    // ต้องมาด้วย session ของ Supabase เท่านั้น — ไม่งั้นคนที่ได้ token หลุดจาก log เอามาต่ออายุตัวเองได้ไม่รู้จบ
    if (!headers.authorization) return status(401, { detail: 'ขอ token ต้องเรียกตรงด้วย session ที่เข้าสู่ระบบ ไม่ใช่ผ่าน ?token=' })
    return { token: await signGatewayToken(user.id), expires_in: GATEWAY_TOKEN_TTL }
  })
