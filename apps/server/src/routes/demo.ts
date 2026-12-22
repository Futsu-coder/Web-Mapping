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

export const demoRoutes = new Elysia({ prefix: '/demo', tags: ['demo'] })
  // หมุดตัวอย่าง 2 จุด เป็น GeoJSON FeatureCollection
  .get('/points', () => demoPoints)
