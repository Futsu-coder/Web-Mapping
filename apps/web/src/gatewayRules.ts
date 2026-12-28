/**
 * กติกาว่า request ไหนเรียกผ่าน ORYCA Gateway — ตรงกับตารางใน docs/gateway-paths.md
 *
 * 1 กติกา = path (regex ของ URL ฝั่งเว็บ มี /api นำหน้า ไม่รวม query) + method ที่ให้ผ่าน Gateway
 * - ตรงทั้ง path และ method → ไป Gateway / ไม่ตรง → เรียก /api ตรง
 * - เพิ่มกติกา = ต้องลงทะเบียน path + method เดียวกันใน Console ก่อน ไม่งั้น Gateway ตอบ 404
 * - ห้ามใส่ PATCH — Gateway ไม่มี method นี้ (ตอบ 405)
 * - คำขอแบบ keepalive (ส่งตอนปิดแท็บ) เรียกตรงเสมอ ไม่ต้องเขียนกติกา (ดู gatewayUrl ใน api.ts)
 */
export type GatewayRule = {
  pattern: RegExp;
  methods: readonly ("GET" | "POST" | "PUT" | "DELETE")[];
};

export const GATEWAY_RULES: readonly GatewayRule[] = [
  // features — /features, /features/{id}
  { pattern: /^\/api\/features(\/\d+)?$/, methods: ["GET", "POST", "DELETE"] },

  // ---- รอลงทะเบียนใน Console (ลงทะเบียนแล้วค่อยเอาคอมเมนต์ออก) ----
  // layers — GET ไม่เข้า เพราะ poll ทุก 5 วิ
  // { pattern: /^\/api\/layers$/, methods: ["POST"] },
  // { pattern: /^\/api\/layers\/\d+$/, methods: ["DELETE"] },
  // { pattern: /^\/api\/layers\/\d+\/fields\/[^/]+\/to-table$/, methods: ["POST"] },

  // ตารางย่อย
  // { pattern: /^\/api\/related-tables$/, methods: ["POST"] },
  // { pattern: /^\/api\/related-tables\/\d+$/, methods: ["DELETE"] },

  // แถวของตารางย่อย — GET ไม่เข้า เพราะ poll ทุก 5 วิ
  // { pattern: /^\/api\/related-records$/, methods: ["POST"] },
  // { pattern: /^\/api\/related-records\/\d+$/, methods: ["DELETE"] },

  // group / คำเชิญ
  // { pattern: /^\/api\/group\/leave$/, methods: ["POST"] },
  // { pattern: /^\/api\/invitations$/, methods: ["GET", "POST"] },
  // { pattern: /^\/api\/invitations\/\d+\/(accept|reject)$/, methods: ["POST"] },

  // การแจ้งเตือน — Upstream URL ใส่ ?limit=100 เป็นค่าคงที่
  // { pattern: /^\/api\/notifications$/, methods: ["GET", "DELETE"] },
  // { pattern: /^\/api\/notifications\/read$/, methods: ["POST"] },

  // ลำดับ / การซ่อน layer
  // { pattern: /^\/api\/layer-preferences$/, methods: ["GET", "PUT"] },
];

/** request นี้ต้องผ่าน Gateway ไหม (url ฝั่งเว็บ เช่น /api/features/12?x=1 — query ไม่นำมาเทียบ) */
export function matchesGateway(url: string, method: string): boolean {
  const path = url.split("?")[0];
  return GATEWAY_RULES.some((r) => r.pattern.test(path) && (r.methods as readonly string[]).includes(method));
}
