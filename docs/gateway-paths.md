# Path ที่เรียกผ่าน ORYCA Gateway

เกณฑ์: **ทุก path เข้า Gateway เป็นค่าเริ่มต้น** — ตัวที่ไม่เข้าต้องมีเหตุผลข้อใดข้อหนึ่ง

1. **ทำไม่ได้ทางเทคนิค** — เช่น Gateway ไม่มี method PATCH (ตอบ 405) หรือตอนเรียกยังไม่มี ORYCA access_token
2. **กินโควตาโดยผู้ใช้ไม่ได้ทำอะไร** — request อัตโนมัติ (poll) กินโควตาของ Package ระดับ Application ที่ผู้ใช้ทุกคนใช้ร่วมกัน และทำให้สถิติใน Console อ่านไม่ออก
3. **ถ้า Gateway พังแล้วผู้ใช้ติดอยู่** — ขั้นตอนที่ต้องผ่านก่อนใช้แอปได้

Path ในตาราง = path ที่ลงทะเบียนใน Console (ไม่มี `/api` นำหน้า) — Upstream URL = `<URL ของ API>/api/<path เดียวกัน>`

## 1. Features

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| GET | `/features` (โหลดครั้งแรก / กดลองใหม่) | ✅ เข้า | service หลัก ข้อมูลที่แสดงบนแผนที่ — นับ 1 ครั้งต่อการเปิดแอป |
| GET | `/features` (โหลดซ้ำเบื้องหลัง) | ❌ ไม่เข้า | กลับมาที่แท็บ / focus / Realtime ต่อใหม่ — ระบบโหลดเองกันข้อมูลตกหล่น ผู้ใช้ไม่ได้กด (`listFeatures(direct)` ใน `api.ts`) |
| GET | `/features/{id}` | ❌ ไม่เข้า | ทุกเครื่องใน group ยิงอัตโนมัติเมื่อคนอื่นบันทึก (Realtime event) |
| POST | `/features` | ✅ เข้า | ผู้ใช้วาดแล้วบันทึกเอง |
| DELETE | `/features/{id}` | ✅ เข้า | ผู้ใช้กดลบเอง |
| PATCH | `/features/{id}` | ❌ ไม่เข้า | Gateway ไม่มี PATCH (ตอบ 405) |
| PUT | `/features/{id}` | ➖ ไม่ลงทะเบียน | เว็บไม่ได้ใช้ |

## 2. Layers

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| GET | `/layers` | ❌ ไม่เข้า | poll ทุก 5 วินาที — กินโควตาของ Package และทำให้สถิติใน Console อ่านไม่ออก |
| POST | `/layers` | ✅ เข้า | ผู้ใช้สร้าง layer เอง นานๆ ครั้ง |
| DELETE | `/layers/{id}` | ✅ เข้า | ผู้ใช้กดลบเอง |
| PATCH | `/layers/{id}` | ❌ ไม่เข้า | Gateway ไม่มี PATCH |
| POST | `/layers/{id}/fields/{key}/to-table` | ✅ เข้า | ผู้ใช้กดแปลงคอลัมน์เป็นตารางย่อยเอง (ต้องลงทะเบียน path นี้แยก) |

## 3. ตารางย่อย (Related tables)

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| POST | `/related-tables` | ✅ เข้า | ผู้ใช้สร้างตารางย่อยเอง |
| DELETE | `/related-tables/{id}` | ✅ เข้า | ผู้ใช้กดลบเอง |
| PATCH | `/related-tables/{id}` | ❌ ไม่เข้า | Gateway ไม่มี PATCH |

## 4. แถวของตารางย่อย (Related records)

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| GET | `/related-records` | ❌ ไม่เข้า | poll ทุก 5 วินาที (เหตุผลเดียวกับ GET `/layers`) |
| POST | `/related-records` | ✅ เข้า | ผู้ใช้กดเพิ่มแถวเอง |
| DELETE | `/related-records/{id}` | ✅ เข้า | ผู้ใช้กดลบแถวเอง |
| PATCH | `/related-records/{id}` | ❌ ไม่เข้า | Gateway ไม่มี PATCH |

## 5. บัญชี / Group / คำเชิญ

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| GET | `/me` | ❌ ไม่เข้า (ยังรอตัดสินใจ) | ใช้ยืนยันว่า login สำเร็จ — ถ้า Gateway พังทั้งหน้าจะขึ้น error |
| PATCH | `/group` | ❌ ไม่เข้า | Gateway ไม่มี PATCH |
| POST | `/group/leave` | ✅ เข้า | ผู้ใช้กดออกจาก group เอง |
| GET | `/invitations` | ❌ ไม่เข้า | โหลดเองตอนเปิดหน้า + ตอนมี Realtime event ผู้ใช้ไม่ได้กด |
| POST | `/invitations` | ✅ เข้า | ผู้ใช้กดเชิญเอง |
| POST | `/invitations/{id}/{action}` | ✅ เข้า | ผู้ใช้กดตอบรับหรือปฏิเสธ (`action` = accept / reject) |

## 6. การแจ้งเตือน

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| GET | `/notifications` | ❌ ไม่เข้า | โหลดเองตอนเปิดหน้า + ตอนมี Realtime event ผู้ใช้ไม่ได้กด |
| POST | `/notifications/read` | ✅ เข้า | เกิดตอนเปิดกระดิ่ง |
| DELETE | `/notifications` | ✅ เข้า | ผู้ใช้กดล้างเอง |

## 7. ลำดับ / การซ่อน layer

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| GET | `/layer-preferences` | ✅ เข้า | เรียกครั้งเดียวตอนโหลดหน้า |
| PUT | `/layer-preferences` (ตอนใช้งาน) | ✅ เข้า | ผู้ใช้ลากเรียงหรือกดซ่อนเอง ส่งรวมเป็นครั้งเดียว (debounce 600ms) |
| PUT | `/layer-preferences` (ตอนปิดแท็บ, keepalive) | ❌ ไม่เข้า | หน้าปิดก่อนต่ออายุ token ทัน และ keepalive ข้าม origin อาจไม่ผ่าน CORS preflight — ถ้าพลาดก็พลาดเงียบๆ ลำดับ layer หาย |

## 8. Login / อื่นๆ

| Method | Path | Gateway | เหตุผล |
|---|---|---|---|
| POST | `/auth/oryca` | ❌ ไม่เข้า | ยังไม่มี access_token — เป็นขั้นตอนแลก id_token ตอน login |
| POST | `/auth/signup` | ❌ ไม่เข้า | สมัครด้วยรหัสผ่าน จึงไม่มี ORYCA token |
| GET | `/health` | ❌ ไม่เข้า | เว็บไม่ได้เรียก ไม่ต้อง login และไม่ใช่ service |
| — | endpoint ของ ORYCA (discovery, authorize, token, JWKS, end_session) | ❌ ไม่เข้า | เป็นของ ORYCA เอง |

## สรุป

- ✅ เข้า Gateway: **17** แถว
- ❌ ไม่เข้า: **17** แถว — PATCH 5, Realtime event 3, poll 2, login 2, โหลดซ้ำเบื้องหลัง 1, health 1, `/me` 1, keepalive 1, endpoint ของ ORYCA 1
- ➖ ไม่ลงทะเบียน: 1 แถว (PUT `/features/{id}` ที่เว็บไม่ได้ใช้)

## สิ่งที่ต้องทำให้ตรงกับตารางนี้

- **เว็บ (`apps/web/src/gatewayRules.ts`)** — กติกาแบบ `{ pattern, methods }` ทีละแถวตามตารางนี้ (เปิดครบแล้ว — เพิ่มกติกาใหม่ต้องลงทะเบียน path + method เดียวกันใน Console ก่อน ไม่งั้นได้ 404); คำขอแบบ `keepalive` และ `GET /features` ที่โหลดซ้ำเบื้องหลัง (`direct`) เรียกตรงเสมอ (`gatewayUrl` ใน `api.ts`)
- **Console** — path `/layers` และ `/related-records` เลือกชิป method เฉพาะ POST ห้ามเลือก GET; path ที่มี `{id}` เลือกเฉพาะ DELETE; `/layer-preferences` เลือก GET + PUT (ลงทะเบียน PUT แล้ว)
- **API** — ไม่ต้องแก้ (`auth.ts` รับ ORYCA access_token ได้ทุก route อยู่แล้ว)
- **ข้อควรรู้** — ทุก path ที่ผ่าน Gateway ถ้าได้ 401 (ต่ออายุแล้วยังไม่ผ่าน) เว็บจะออกจากระบบทันที — path ยิ่งมากยิ่งมีโอกาสโดนเด้งออก
- **นำ GET `/layers`, GET `/related-records` เข้าเมื่อเลิก poll** (เปิด Realtime ของตารางพวกนี้ใน Supabase แทน)
