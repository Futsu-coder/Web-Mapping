import { errors as joseErrors, jwtVerify, SignJWT } from 'jose'

// token ของเราสำหรับ request ที่ผ่าน ORYCA Gateway
// Gateway ไม่ส่ง header Authorization ของผู้ใช้ต่อให้ upstream แต่ส่ง query ต่อ → แนบ token ไว้ใน URL (?token=)
// ไม่ใช้ access_token ของ Supabase / ORYCA ตรงๆ เพราะ URL ถูกบันทึกลง log ของ Gateway / Vercel ได้
// → token ของเรา "อายุสั้น + ใช้ได้กับ API ของเราเท่านั้น" หลุดไปก็เสียหายน้อย
// ความลับใช้เซ็นอยู่ใน env GATEWAY_TOKEN_SECRET (เฉพาะ server ห้ามขึ้น git / ห้ามส่งไปหน้าเว็บ)
const secretText = process.env.GATEWAY_TOKEN_SECRET?.trim()
const secret = secretText && secretText.length >= 32 ? new TextEncoder().encode(secretText) : null
if (secretText && !secret) console.warn('GATEWAY_TOKEN_SECRET สั้นเกินไป (ต้องยาวอย่างน้อย 32 ตัวอักษร) — ปิดการเรียกผ่าน Gateway')

const ISSUER = 'web-mapping'
const AUDIENCE = 'oryca-gateway'
/** ใช้ได้กับทุก route ที่ใช้ plugin auth (ทุก method) */
const SCOPE = 'api'
export const GATEWAY_TOKEN_TTL = 5 * 60

export const gatewayTokenEnabled = secret !== null
export const NOT_CONFIGURED = 'ยังไม่ได้ตั้งค่า GATEWAY_TOKEN_SECRET บน server'

export const signGatewayToken = (userId: string) =>
  new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${GATEWAY_TOKEN_TTL}s`)
    .sign(secret!)

/** ตรวจแล้วคืน user id (sub) หรือข้อความ error ภาษาไทย */
export async function verifyGatewayToken(token: string): Promise<{ sub: string } | { error: string }> {
  if (!secret) return { error: NOT_CONFIGURED }
  try {
    // ตรวจลายเซ็น + ผู้ออก + ผู้รับ + อายุ (exp) — algorithms ล็อกไว้ กันคนเปลี่ยน alg ใน header
    const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] })
    if (payload.scope !== SCOPE) return { error: 'token นี้ใช้กับ API นี้ไม่ได้ กรุณาขอใหม่' }
    if (!payload.sub) return { error: 'token ไม่ถูกต้อง' }
    return { sub: payload.sub }
  } catch (e) {
    if (e instanceof joseErrors.JWTExpired) return { error: 'token หมดอายุ กรุณาขอใหม่' }
    if (e instanceof joseErrors.JOSEError) return { error: 'token ไม่ถูกต้อง' }
    throw e
  }
}
