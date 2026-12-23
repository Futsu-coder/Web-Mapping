import { Elysia } from 'elysia'

// ข้อมูลตัวอย่างสำหรับทดสอบ ORYCA Gateway (ใส่ URL ของ route นี้เป็น Upstream URL ใน Console)
// ไม่ใช้ plugin auth: Gateway เป็นคนตรวจ access_token ของ ORYCA ให้แล้ว ส่วน API เรารู้จักแค่ token ของ Supabase
// ใครมี URL ก็เปิดดูได้ → ใส่ได้เฉพาะข้อมูลตัวอย่าง ห้ามดึงข้อมูลจริงจาก database
const demoPoints = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 1,
      geometry: { type: 'Point', coordinates: [100.4913, 13.75] }, // GeoJSON เรียง [lng, lat]
      properties: { name: 'พระบรมมหาราชวัง', description: 'กรุงเทพมหานคร' }
    },
    {
      type: 'Feature',
      id: 2,
      geometry: { type: 'Point', coordinates: [98.9217, 18.805] },
      properties: { name: 'วัดพระธาตุดอยสุเทพ', description: 'เชียงใหม่' }
    }
  ]
}

// ---------- สะท้อน request (ชั่วคราว ไว้ทดสอบว่า Gateway ส่งอะไรต่อมาบ้าง — ทดสอบเสร็จแล้วลบทิ้ง) ----------
// ตอบเฉพาะ "ชื่อ" header / query และขนาด+hash ของ body: ไม่สะท้อนค่าจริง เพราะ Gateway อาจเติม header ลับมา
// ถ้าสะท้อนกลับ ใครเรียกก็เห็น — ยกเว้นรายการข้างล่างที่ไม่ใช่ความลับและช่วยดูผล
const SHOW_HEADER = new Set(['x-test', 'content-type', 'content-length', 'user-agent', 'origin'])
const SHOW_QUERY = new Set(['test'])
const MAX_BODY_ECHO = 500

async function echo({ request }: { request: Request }) {
  const url = new URL(request.url)
  const raw = new Uint8Array(await request.arrayBuffer())
  const text = new TextDecoder().decode(raw)
  const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', raw)).toString('hex')

  const headers: Record<string, string> = {}
  request.headers.forEach((value, name) => {
    headers[name] = SHOW_HEADER.has(name) ? value : `(ซ่อน, ยาว ${value.length})`
  })
  const query: Record<string, string> = {}
  url.searchParams.forEach((value, key) => {
    query[key] = SHOW_QUERY.has(key) ? value : `(ซ่อน, ยาว ${value.length})`
  })

  return {
    method: request.method,
    path: url.pathname,
    query,
    headers,
    body: {
      bytes: raw.length,
      sha256, // เทียบกับ hash ที่คำนวณฝั่งส่ง → รู้ว่า Gateway แก้ body ระหว่างทางไหม
      // body เป็นของที่ผู้เรียกส่งมาเอง สะท้อนกลับได้ (ตัดให้สั้น)
      text: text.length > MAX_BODY_ECHO ? `${text.slice(0, MAX_BODY_ECHO)}…` : text
    }
  }
}

export const demoRoutes = new Elysia({ prefix: '/demo', tags: ['demo'] })
  // หมุดตัวอย่าง 2 จุด เป็น GeoJSON FeatureCollection
  .get('/points', () => demoPoints)
  // ทุก method + path ย่อยอะไรก็ได้ (เช่น /demo/echo/42) — parse: 'none' = ไม่ให้ Elysia อ่าน body ก่อน จะได้ hash ของจริง
  .all('/echo', echo, { parse: 'none' })
  .all('/echo/*', echo, { parse: 'none' })
