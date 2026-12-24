# แผน: ทุก request ของผู้ใช้เรียก API ผ่าน ORYCA Gateway

สถานะ: **กำลังทำ** (ตัดสินใจ 2026-12-24) · branch `feat/oryca-login`

## การตัดสินใจ (2026-12-24)
- **ORYCA เป็นทาง login เดียว** — เอา login/สมัครด้วยชื่อผู้ใช้ + รหัสผ่านออก (`AuthDialog`, `POST /api/auth/signup`)
  เหตุผล: โจทย์ให้ Service ถูกเรียกผ่าน ORYCA Gateway และ Gateway ตรวจ access_token ของ ORYCA → คนที่ login ด้วยรหัสผ่านของเราไม่มี token นี้ ผ่าน Gateway ไม่ได้
- **ข้อมูลเดิมบน Supabase ล้างได้** → ไม่ทำ flow ผูกบัญชีเดิมกับ ORYCA (ล้างหลังทดสอบบน production ผ่านแล้ว — ผู้ใช้สั่งเอง)
- **ระบุตัวผู้ใช้ด้วย token ของเราใน `?token=`** (ทาง B แบบง่าย): JWT HS256 อายุ 5 นาที ใช้ได้ทุก method
  - ไม่ส่ง access_token ของ ORYCA ใน URL: ถ้าหลุดจาก log ใช้เรียก Service อื่นในแพ็กเกจในนามผู้ใช้ได้ / token ของเราใช้ได้แค่ API เรา 5 นาที
  - ไม่ทำ token เขียนแบบใช้ครั้งเดียว (ผูก method/path/body + ตาราง `jti`) — Gateway ตรวจ token ของ ORYCA ซ้ำอีกชั้นอยู่แล้ว และทางนี้จะถูกแทนด้วยปุ่ม "ยืนยันตัวตนด้วย Token" ของ Gateway
- ตรวจ token ที่ **plugin `auth` จุดเดียว** → route เดิมใช้ได้ทั้งเรียกตรง (Bearer ของ Supabase) และผ่าน Gateway (`?token=`)
- **PATCH เรียกตรง** (Gateway ไม่มี PATCH → 405) — เขียนเป็นเหตุผลในตาราง endpoint + feedback ให้ ORYCA เพิ่ม PATCH

## flow ของ 1 request (ตัวอย่าง: สร้าง feature)
```
เว็บ ── POST /api/gateway-token (ตรง, Bearer Supabase) ──▶ API   ← เฉพาะตอน cache หมด (เหลือ < 30 วิ)
     ◀── { token, expires_in: 300 }
เว็บ ── POST <Gateway>/features?token=<JWT>  + Authorization: Bearer <ORYCA access_token> ──▶ Gateway
        Gateway ตรวจ ORYCA token + แพ็กเกจ + นับโควตา → ส่งต่อ body + query (ตัด Authorization)
Gateway ── POST /api/features?token=<JWT> ──▶ plugin auth ตรวจ JWT → loadUser(sub) → route เดิม → Supabase
```
Realtime ของ Supabase ไม่ผ่าน Gateway (WebSocket ตรง ไม่นับโควตา)

## สิ่งที่รู้แล้วเกี่ยวกับ Gateway (ทดสอบด้วย `/api/demo/echo` 2026-12-23)
| เรื่อง | ผล |
|---|---|
| ส่ง body ต่อ | ✅ ครบ ไม่ถูกแก้ (sha256 ตรง) |
| path ที่มีตัวแปร | ✅ path `/feature/{id}` + Upstream `.../echo/{id}` → upstream ได้ `/echo/42` |
| method ใน Console | GET / POST / PUT / DELETE — **ไม่มี PATCH** (405 `METHOD_NOT_ALLOWED`) |
| CORS | ✅ ทุก method + `Content-Type: application/json` / ❌ header ที่ตั้งชื่อเอง (เช่น `X-Test`) ถูกบล็อก |
| `Authorization` ของผู้ใช้ | ❌ ไม่ส่งต่อให้ upstream |
| query | ✅ ส่งต่อ (พี่เลี้ยงยืนยัน) |
| Upstream URL | ตั้ง **ราย path** |
| ปุ่ม "ยืนยันตัวตนด้วย Token" | ส่ง token ของ ORYCA ต่อให้ upstream (พี่ยืนยัน) แต่ตอนนี้กดเปิดแล้วบันทึก ค่ากลับเป็นปิด (น่าจะบั๊ก Console) |
| บัญชี admin | เรียกจากโค้ดไม่ได้ (403 `PROVIDER_CONSOLE_ONLY`) |

## 17 path ที่ต้องลงทะเบียนใน Console (ผู้ใช้ทำเอง)
Upstream = `<URL ของ Vercel>/api` + path เดียวกัน (path ใน Gateway = path ของ API ตัด `/api` → เว็บแปลง URL ได้ตรงๆ)

| # | path ใน Gateway | method ที่ติ๊ก | ใช้ทำอะไร |
|---|---|---|---|
| 1 | `/features` | GET, POST | รายการ feature / สร้าง |
| 2 | `/features/{id}` | GET, PUT, DELETE | ดูตัวเดียว / แทนทั้งก้อน / ลบ |
| 3 | `/layers` | GET, POST | layer + ตารางย่อย / สร้าง layer |
| 4 | `/layers/{id}` | DELETE | ลบ layer |
| 5 | `/layers/{id}/fields/{key}/to-table` | POST | แปลงคอลัมน์เป็นตารางย่อย |
| 6 | `/related-tables` | POST | สร้างตารางย่อย |
| 7 | `/related-tables/{id}` | DELETE | ลบตารางย่อย |
| 8 | `/related-records` | GET, POST | แถวทั้งหมด / เพิ่มแถว |
| 9 | `/related-records/{id}` | DELETE | ลบแถว |
| 10 | `/layer-preferences` | GET, PUT | ลำดับ/ซ่อน layer ของตัวเอง |
| 11 | `/me` | GET | บัญชี + group + สมาชิก |
| 12 | `/group` | — (PATCH อย่างเดียว → เรียกตรง) | เปลี่ยนชื่อ group |
| 13 | `/group/leave` | POST | ออกจาก group |
| 14 | `/invitations` | GET, POST | คำเชิญ / เชิญ |
| 15 | `/invitations/{id}/{action}` | POST | ตอบรับ/ปฏิเสธคำเชิญ |
| 16 | `/notifications` | GET, DELETE | แจ้งเตือน / ล้าง |
| 17 | `/notifications/read` | POST | อ่านแล้ว |

**ต้องเช็ก:** path 5 และ 15 มีตัวแปร 2 ตัว — echo ทดสอบแค่ตัวเดียว

### endpoint ที่ไม่ผ่าน Gateway (เหตุผลสำหรับพี่เลี้ยง)
| endpoint | เหตุผล |
|---|---|
| `/api/auth/oryca` | ขั้นตอน login เอง — ยังไม่มี Supabase session (ไก่กับไข่) |
| `/api/gateway-token` | ออก token ที่ต้องใช้แนบไปกับ request ที่ผ่าน Gateway |
| PATCH ทุกตัว (feature / layer / ตารางย่อย / แถว / ชื่อ group) | Gateway ไม่รองรับ PATCH (405) |
| keepalive ของ `PUT /layer-preferences` ตอนปิดหน้า | ต้องส่งทันทีโดยไม่รอขอ token |
| `/api/health`, `/api/demo/*` | ไม่ใช่ API ของผู้ใช้ (ตรวจสถานะ / ทดสอบ Gateway) |
| Realtime | WebSocket ของ Supabase ไม่ได้ผ่าน API ของเรา |

## งานฝั่ง server
1. ✅ `gatewayToken.ts`: `signGatewayToken(userId)` / `verifyGatewayToken(token)` (HS256, iss/aud/exp, scope `api`, env `GATEWAY_TOKEN_SECRET`)
2. ✅ `auth.ts` plugin `auth`: มี Bearer → Supabase แบบเดิม / ไม่มี แต่มี `?token=` → ตรวจ JWT ของเรา → `loadUser(sub)`
3. ✅ `routes/gateway.ts`: `POST /api/gateway-token` ออก token scope `api` · `GET /api/gateway/features` ยังอยู่ (ปุ่ม "แสดงข้อมูลจาก ORYCA" ใช้อยู่ — รอผู้ใช้ตัดสินใจ)
4. ✅ ลบ `POST /api/auth/signup`
5. ⬜ ลบ `/api/demo/echo` เมื่อทดสอบเสร็จ (ตอนนี้เปิดบน production)

## งานฝั่งเว็บ
1. ✅ `lib/gateway.ts` + `request()` ใน `api.ts`: ผ่าน Gateway เมื่อ ตั้ง `ORYCA_GATEWAY_BASE_URL` + มี ORYCA token ในเครื่อง + method ≠ PATCH + ไม่ใช่ keepalive + path ไม่ใช่ auth / gateway-token / demo
   - URL = `ORYCA_GATEWAY_BASE_URL` + path ตัด `/api` (คง query เดิม) + `token`
   - token ของเรา cache ใน memory จนเหลือ < 30 วิ
   - 401 จาก Gateway (body มี `code`) → ต่ออายุ ORYCA แล้วยิงซ้ำ 1 ครั้ง / 401 จาก server เรา → ขอ token ของเราใหม่แล้วยิงซ้ำ 1 ครั้ง / 402 403 404 429 → ข้อความไทย
   - ต่อ ORYCA ไม่ได้ (refresh_token หมด) → ออกจากระบบ ให้ login ใหม่
2. ✅ เก็บ token ของ ORYCA ใน localStorage (เดิม sessionStorage) — แถบใหม่ก็เรียกผ่าน Gateway ได้ ไม่ตกไปเรียกตรง
   - หลายแถบต่ออายุพร้อมกัน แถบที่แพ้ refresh จะอ่าน token ใหม่จาก localStorage ที่แถบอื่นเขียนไว้
3. ✅ `AuthDialog`: เหลือปุ่ม Login with ORYCA อย่างเดียว
4. `ORYCA_GATEWAY_BASE_URL` = URL ของ Service ถึง BasePath (`https://<ORYCA host>/gateway/api/resources/<BasePath>`) — ว่าง = เรียกตรงทั้งหมด (dev ที่ยังไม่ลงทะเบียน path)
   `ORYCA_GATEWAY_URL` เดิม = ของปุ่ม "แสดงข้อมูลจาก ORYCA" ไม่เปลี่ยน

## โควตา
`useLayerData` poll ทุก 5 วิ → ผ่าน Gateway = ~720 request / ชม. / แถบ — ปรับโควตาใน Console หรือลด poll (พึ่ง Realtime) ภายหลัง

## ทดสอบ
- ในเครื่อง: `app.handle()` — ไม่มี token → 401 / token ปลอม / หมดอายุ / scope ผิด → 401 / route ที่มี query schema ไม่ปฏิเสธ `token` ที่เกินมา
- `bun run build` + `bun run lint`
- ผ่าน Gateway จริง (ผู้ใช้ทำ): ลงทะเบียน 17 path → ตั้ง env → deploy → Login with ORYCA → ใช้งานปกติ แล้วดูใน DevTools Network ว่า request ไปที่ Gateway + ยอดใช้งานขึ้นใน Console

## สิ่งที่ผู้ใช้ต้องทำเอง (ห้ามแตะ ORYCA Console แทน)
- ลงทะเบียน 17 path + ใส่ Service เข้าแพ็กเกจ
- ตั้ง `ORYCA_GATEWAY_BASE_URL` (+ `GATEWAY_TOKEN_SECRET`) ใน `.env` / Vercel แล้ว redeploy
- ล้างข้อมูลเดิมบน Supabase หลังทดสอบผ่าน

## เมื่อปุ่ม "ยืนยันตัวตนด้วย Token" ใช้ได้ (ท่ามาตรฐาน pass-through)
1. ทดสอบกับ `/api/demo/echo`: token มาที่ header ไหน / เป็น JWT ไหม / `aud` = client_id เราไหม / `sub` ตรงกับ id_token ไหม
2. แก้แค่ plugin `auth`: อ่าน token จาก header นั้น → ตรวจ JWKS ของ ORYCA (ใช้ `getVerifier` ใน `routes/oryca.ts`) + `aud` → หา `sub` ใน `oryca_identities`
3. ลบ `/api/gateway-token`, `?token=` และ cache token ใน `lib/gateway.ts`
