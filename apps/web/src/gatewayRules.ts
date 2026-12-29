/**
 * กติกาว่า request ไหนเรียกผ่าน ORYCA Gateway — ใช้ Gateway ติดตามพฤติกรรมผู้ใช้ใน Console
 *
 * 1 กติกา = path (regex ของ URL ฝั่งเว็บ มี /api นำหน้า ไม่รวม query) + method ที่ให้ผ่าน Gateway
 * - ตรงทั้ง path และ method → ไป Gateway / ไม่ตรง → เรียก /api ตรง
 * - เพิ่มกติกา = ต้องลงทะเบียน path + method เดียวกันใน Console ก่อน ไม่งั้น Gateway ตอบ 404
 * - ใส่เฉพาะ request ที่เกิดจากผู้ใช้ทำเอง — request อัตโนมัติไม่ใส่ เพราะกินโควตาของ Package และทำให้ตัวเลขเพี้ยน:
 *   GET /layers, GET /related-records (poll ทุก 5 วิ), GET /features/{id} (ทุกเครื่องใน group ยิงเมื่อคนอื่นบันทึก),
 *   GET /invitations, GET /notifications (โหลดเองตอนเปิดหน้า + ตอนมี Realtime event)
 * - ห้ามใส่ PATCH — Gateway ไม่มี method นี้ (ตอบ 405)
 * - ไม่ใส่ /me, /auth/* — ถ้า Gateway พังผู้ใช้จะติดอยู่ / ตอนเรียกยังไม่มี ORYCA token
 * - คำขอแบบ keepalive (ส่งตอนปิดแท็บ) และ direct (โหลดซ้ำเบื้องหลัง) เรียกตรงเสมอ ไม่ต้องเขียนกติกา (ดู gatewayUrl ใน api.ts)
 */
export type GatewayRule = {
  pattern: RegExp;
  methods: readonly ("GET" | "POST" | "PUT" | "DELETE")[];
};

export const GATEWAY_RULES: readonly GatewayRule[] = [
  // ===== 1. Features =====
  // GET  /features       = จำนวนครั้งที่เปิดแอป (โหลดครั้งแรก + กดลองใหม่) — โหลดซ้ำเบื้องหลังเรียกตรง (listFeatures(direct) ใน api.ts)
  // POST /features       = ผู้ใช้สร้าง feature กี่อัน (Point/LineString/Polygon นับรวมกัน)
  { pattern: /^\/api\/features$/, methods: ["GET", "POST"] },
  // DELETE /features/{id} = ผู้ใช้ลบ feature กี่อัน (GET /features/{id} ไม่เข้า — ดูหัวไฟล์)
  { pattern: /^\/api\/features\/\d+$/, methods: ["DELETE"] },

  // ===== 2. Layers =====
  // POST /layers = สร้าง layer กี่อัน
  { pattern: /^\/api\/layers$/, methods: ["POST"] },
  // DELETE /layers/{id} = ลบ layer กี่อัน
  { pattern: /^\/api\/layers\/\d+$/, methods: ["DELETE"] },
  // POST /layers/{id}/fields/{key}/to-table = ใช้ฟีเจอร์แปลงคอลัมน์เป็นตารางย่อยกี่ครั้ง
  { pattern: /^\/api\/layers\/\d+\/fields\/[^/]+\/to-table$/, methods: ["POST"] },

  // ===== 3. ตารางย่อย =====
  // POST /related-tables = สร้างตารางย่อยกี่ตาราง
  { pattern: /^\/api\/related-tables$/, methods: ["POST"] },
  // DELETE /related-tables/{id} = ลบตารางย่อยกี่ตาราง
  { pattern: /^\/api\/related-tables\/\d+$/, methods: ["DELETE"] },

  // ===== 4. แถวของตารางย่อย =====
  // POST /related-records = กรอกข้อมูลกี่แถว (เช่น ผลสำรวจแต่ละรอบ)
  { pattern: /^\/api\/related-records$/, methods: ["POST"] },
  // DELETE /related-records/{id} = ลบแถวกี่แถว
  { pattern: /^\/api\/related-records\/\d+$/, methods: ["DELETE"] },

  // ===== 5. Group / คำเชิญ =====
  // POST /group/leave = มีคนออกจาก group กี่คน
  { pattern: /^\/api\/group\/leave$/, methods: ["POST"] },
  // POST /invitations = ชวนคนเข้า group กี่ครั้ง
  { pattern: /^\/api\/invitations$/, methods: ["POST"] },
  // POST /invitations/{id}/{action} = ตอบรับ/ปฏิเสธคำเชิญกี่ครั้ง (action = accept / reject)
  { pattern: /^\/api\/invitations\/\d+\/(accept|reject)$/, methods: ["POST"] },

  // ===== 6. การแจ้งเตือน =====
  // POST /notifications/read = เปิดดูการแจ้งเตือนกี่ครั้ง
  { pattern: /^\/api\/notifications\/read$/, methods: ["POST"] },
  // DELETE /notifications = ล้างการแจ้งเตือนกี่ครั้ง
  { pattern: /^\/api\/notifications$/, methods: ["DELETE"] },

  // ===== 7. ลำดับ / การซ่อน layer =====
  // GET /layer-preferences = จำนวนครั้งที่เปิดแอป (เรียกครั้งเดียวต่อการเปิดหน้า)
  // PUT /layer-preferences = ผู้ใช้เรียง/ซ่อน layer กี่ครั้ง (ลากหลายครั้งติดกันรวมเป็นครั้งเดียว — debounce 600ms)
  //   ตอนปิดแท็บส่งแบบ keepalive → เรียกตรงเอง ไม่นับ
  { pattern: /^\/api\/layer-preferences$/, methods: ["GET", "PUT"] },
];

/** request นี้ต้องผ่าน Gateway ไหม (url ฝั่งเว็บ เช่น /api/features/12?x=1 — query ไม่นำมาเทียบ) */
export function matchesGateway(url: string, method: string): boolean {
  const path = url.split("?")[0];
  return GATEWAY_RULES.some((r) => r.pattern.test(path) && (r.methods as readonly string[]).includes(method));
}
