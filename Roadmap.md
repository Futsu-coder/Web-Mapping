# Roadmap — ต่อ Web Mapping App กับ ORYCA

> อัปเดตล่าสุด: 2026-12-22 · branch ปัจจุบัน `feat/oryca-login`

สัญลักษณ์: ✅ เสร็จ · 🚧 กำลังทำ · ⬜ ยังไม่เริ่ม

## ภาพรวม

| เฟส | งาน | สถานะ |
|---|---|---|
| 0 | Web Mapping App เดิม (แผนที่, CRUD 3 ชนิด, REST API + GeoJSON, Layer/ตารางย่อย, deploy Vercel) | ✅ |
| 1 | เตรียมตัว: ศึกษา OIDC / OAuth 2.0 / API Gateway, ลงทะเบียนแอปใน ORYCA Console | ✅ |
| 2 | Login ผ่าน ORYCA (OIDC + PKCE) บน localhost | 🚧 |
| 3 | เรียก API Service ผ่าน ORYCA Gateway แล้วแสดงผลบนแผนที่ | ⬜ |
| 4 | Package ระดับ Application | 🚧 |
| 5 | Deploy ขึ้น Vercel + นำเสนอ | ⬜ |
| ตลอดโครงการ | Feedback รายวัน/รายสัปดาห์, อัด Jam ตอนเจอ error, จดข้อสังเกต | 🚧 |

---

## เฟส 1 — เตรียมตัว ✅

- ✅ อ่านโจทย์จากเอกสารพี่เลี้ยง, สรุปกติกา ORYCA (ไม่แตะของคนอื่น/config, secret ไม่ขึ้น git, ตั้งชื่อนำหน้าด้วยชื่อตัวเอง)
- ✅ ลงทะเบียน Client ใน Console: **Public**, Development, scope `openid profile offline_access`, ปิด M2M
- ✅ redirect URI: `http://localhost:5173/auth/callback`
- ✅ เช็ก Discovery (2026-12-17): token endpoint เปิด CORS ให้ localhost:5173, รองรับ PKCE S256, `offline_access` และ `end_session`, issuer ตรงกับที่ Discovery บอก → ใช้ `oidc-client-ts` ฝั่งเว็บได้
- ✅ ตัดสินใจไม่ใช้ Better Auth (ชนกับ Supabase Auth)

## เฟส 2 — Login ผ่าน ORYCA 🚧

แนวทาง (ทาง A): เว็บได้ token จาก ORYCA → server ตรวจแล้วออก **Supabase session** ให้ → ระบบเดิม (API / RLS / Realtime) ใช้ต่อได้ ไม่ต้องแก้

```
เว็บ ──(PKCE)──▶ ORYCA ──code──▶ /auth/callback ──id_token──▶ POST /api/auth/oryca
                                                              │ ตรวจด้วย jose (JWKS ของ ORYCA)
                                                              │ หา/สร้างบัญชีจาก sub (oryca_identities)
                                                              ▼ admin.generateLink + verifyOtp
                                                         Supabase session ──▶ เว็บใช้ต่อเหมือนเดิม
```

**ตั้งค่า**
- ✅ ติดตั้ง `oidc-client-ts`
- ✅ `vite.config.ts` ส่ง `ORYCA_DISCOVERY_URL` / `ORYCA_ISSUER` / `ORYCA_CLIENT_ID` ให้เว็บ (ชื่อใน `.env` ไม่มี `VITE_`) + `strictPort: 5173`
- ✅ เพิ่มช่อง ORYCA_* ใน `.env.example`

**ฝั่งเว็บ**
- ✅ `lib/oryca.ts` สร้าง `UserManager` (code + PKCE, scope `openid profile offline_access`)
- ✅ ปุ่ม "Login with ORYCA" ในหน้า login (`AuthDialog`) — ทดสอบแล้ว: กดแล้วไปถึงหน้า login ของ ORYCA
- ✅ หน้า `/auth/callback` (`OrycaCallback`, เช็ก path ใน `main.tsx`) รับ code → แลก token → ส่ง id_token ไป server → ตั้ง Supabase session → กลับไปหน้าแผนที่
- 🚧 เก็บ access/refresh token ของ ORYCA (เก็บใน sessionStorage + `automaticSilentRenew` แล้ว ยังไม่ได้ทดสอบจริง) ไว้ใช้เรียก Gateway (เฟส 3) + ต่ออายุอัตโนมัติ (access_token อายุ 15 นาที)
- ✅ Logout: บัญชีที่มาจาก ORYCA (ดู `oryca_sub` ใน user_metadata) → `signoutRedirect` ไป `end_session` แล้วกลับ `http://localhost:5173/` (`logoutOryca` ใน `lib/oryca.ts`) — ลงทะเบียน post-logout redirect URI ใน Console แล้ว

**ฝั่ง server**
- ✅ ตาราง `oryca_identities` (`sub` → `user_id`) + RLS (`sql/oryca.sql`) รันใน DB แล้ว
- ✅ `POST /api/auth/oryca` (`routes/oryca.ts`): ตรวจ id_token ด้วย `jose` (issuer, audience = client_id, อายุ) → หา/สร้างบัญชี + profile/group → คืน session
- ✅ error ที่ชัดเจน: token ผิด/หมดอายุ → 401

**ทดสอบ (localhost)**
- ✅ login ครั้งแรก = สร้างบัญชีใหม่ (2026-12-18), ครั้งต่อไป = บัญชีเดิม (2026-12-22)
- ✅ logout แล้ว login ORYCA ใหม่ = ได้บัญชีเดิม (2026-12-22)
- ✅ login ด้วย username/password แบบเดิมยังใช้ได้ (2026-12-22)
- ✅ รีเฟรชหน้าแล้ว session ยังอยู่ (2026-12-22)
- ✅ logout แล้วออกจาก ORYCA ด้วย (`end_session`) (2026-12-22)

## เฟส 3 — เรียก API ผ่าน ORYCA Gateway 🚧

### API ที่จะใส่ / ไม่ใส่ใน Service ของ ORYCA (ข้อเสนอ — รอยืนยันกับพี่เลี้ยง)

ข้อจำกัดของ Gateway ที่ใช้คัด (ยืนยันแล้ว 2026-12-16):
1. ลงทะเบียนเป็น **ราย path** แต่ละ path มี Upstream URL ของตัวเอง เอกสารไม่พูดถึง wildcard → path ที่มี `:id` หรือ `{z}/{x}/{y}` ทำไม่ได้
2. query param ในตาราง Parameters เป็น **ค่าคงที่** ผู้ใช้ส่งค่าอื่นมาก็ไม่เปลี่ยน → อยากได้ตัวกรองต่างกันต้องแยก path
3. ทุก request นับยอดเข้า **Package ของแอป** (เฟส 4) → อะไรที่ยิงถี่มากจะทำให้โควตาหมดเร็ว
4. เรียกได้ด้วย access_token ของผู้ใช้บริการเท่านั้น → ต้อง login ORYCA ก่อน (เฟส 2)

**✅ ใส่**

| path ใน Gateway | Upstream | เหตุผล |
|---|---|---|
| `/health` | `<URL ของ Vercel>/api/health` | path คงที่ ไม่ต้องใช้ token ของเรา ตอบเร็ว → ใช้ทดสอบ Gateway ครั้งแรก (token, CORS, การนับยอด, header ถูกส่งต่อไหม) ก่อนต่อของจริง |
| `/features` | `<URL ของ Vercel>/api/features` | ตัวหลักของเฟสนี้: อ่านอย่างเดียว ได้ **GeoJSON** FeatureCollection ทั้ง group ใน path เดียว วาดบนแผนที่ได้เลย — แต่ API เราตรวจ token ของ Supabase อยู่ ต้องเพิ่มให้รับ access_token ของ ORYCA ด้วย (ตรวจด้วย `jose` แล้วหาบัญชีจาก `oryca_identities`) และต้องรู้ก่อนว่า Gateway ส่ง header `Authorization` ต่อให้ upstream ไหม |

**❌ ไม่ใส่**

| API | เหตุผล |
|---|---|
| `GET/PATCH/DELETE /api/features/:id` และ route อื่นที่มี `:id` (layers, related-records, notifications, invitations) | มี id ใน path แต่ Gateway ไม่มี wildcard → ต้องลงทะเบียน 1 path ต่อ 1 id ซึ่งทำไม่ได้ |
| `POST/PATCH/DELETE` ทุกตัวของเรา (สร้าง/แก้/ลบ feature, layer, ตารางย่อย, group) | ใช้สิทธิ์ราย feature/group (เจ้าของ, เจ้าของ group) ที่ผูกกับ Supabase session + Realtime → ทำผ่าน API เดิมตรงๆ ดีกว่า ไม่มีประโยชน์ที่จะอ้อม Gateway |
| `/api/auth/signup`, `/api/auth/oryca` | เป็นขั้นตอน login เอง — ยังไม่มี token ตอนเรียก จะผ่าน Gateway ที่ต้องใช้ token ไม่ได้ (ไก่กับไข่) |
| Vector tiles ของ OpenFreeMap, Terrain tiles ของ AWS | path เป็น `{z}/{x}/{y}` (ไม่มี wildcard) และเปิดแผนที่ครั้งเดียวโหลดหลายสิบ–หลายร้อยไฟล์ → โควตาหมดเร็ว, แผนที่ช้าลง |
| ค้นหาสถานที่ (Nominatim `/search?q=…`) | คำค้นเปลี่ยนทุกครั้ง แต่ query ใน Gateway เป็นค่าคงที่ → ใช้ไม่ได้ ถ้าทดสอบแล้วพบว่า query ที่ไม่อยู่ในตารางถูกส่งต่อ ค่อยพิจารณาใหม่ (ระวังเงื่อนไข 1 req/วินาที ของ Nominatim ที่จะรวมเป็นของทุกคนในแอป) |
| `/api/me`, `/api/layer-preferences` | ข้อมูลส่วนตัวของบัญชีในแอปเรา ไม่ได้แสดงบนแผนที่ และต้องใช้ Supabase session อยู่แล้ว |

### ขั้นตอน

> Upstream ต้องเป็น URL สาธารณะ (Gateway มองไม่เห็น localhost) → ใช้ path จริงบน Vercel; ตัดแผน USGS ออกแล้ว (2026-12-22)

- ⬜ ยืนยันรายการด้านบนกับพี่เลี้ยง แล้วหาบัญชีผู้ใช้บริการที่ได้สิทธิ์ผ่านแพ็กเกจ (บัญชี admin เรียกจากโค้ดไม่ได้ → 403 `PROVIDER_CONSOLE_ONLY`)
- ⬜ ลงทะเบียน `/health` (Upstream = URL ของ Vercel) ก่อน → ทดสอบ token / CORS / การนับยอด
- ✅ ทดสอบ 2026-12-22: เซอร์วิส Upstream = `<URL ของ Vercel>/api/features` ยิงจาก DevTools บน localhost:5173 ด้วย access_token ของบัญชี user → `401 {"detail":"ต้องเข้าสู่ระบบก่อน"}` (ข้อความจาก server เรา)
  - ✅ **ไม่ติด CORS** → เว็บบน localhost เรียก Gateway ตรงได้ ไม่ต้องมี proxy
  - ✅ access_token จาก login ผ่านด่าน token + แพ็กเกจของ Gateway แล้วส่งต่อถึง Vercel จริง
  - ❌ **Gateway ไม่ส่ง header `Authorization` ของผู้ใช้ต่อให้ upstream** (server ไม่เห็น token เลย) → `/features` ระบุตัวผู้ใช้จาก token ที่ส่งต่อไม่ได้
  - ⬜ ยังไม่รู้: Gateway ส่ง header อื่นที่บอกตัวผู้ใช้ไหม (ต้องมี endpoint สะท้อนชื่อ header) / query ที่ไม่อยู่ในตาราง Parameters ถูกส่งต่อไหม
  - admin login แอปไม่ได้ (บัญชีผู้ให้บริการใช้ได้แค่ "ดูตัวอย่าง" ใน Console) → ทดสอบด้วยบัญชี user เท่านั้น
- ✅ เพื่อนทำ (commit `eaec31b`, 2026-12-22): `GET /api/demo/points` (`routes/demo.ts`) = หมุดตัวอย่าง 2 จุด GeoJSON **ไม่ต้อง login** → ใช้เป็น Upstream แล้วเรียกผ่าน Gateway ได้จริง (ยอดใช้งานขึ้นใน Console)
  - ข้อควรรู้: endpoint นี้เปิดให้ทุกคนที่รู้ URL ของ Vercel (ข้าม Gateway ได้) → ใส่ได้เฉพาะข้อมูลตัวอย่าง; ยังไม่แก้ปัญหาระบุตัวผู้ใช้ของ `/features`
- ✅ พี่เลี้ยงบอก (2026-12-23): Gateway ส่ง **query** ต่อให้ upstream → แนบ token ของเราใน URL แทน header
- ✅ server (2026-12-23, `routes/gateway.ts`): ไม่ใช้ access_token ของ Supabase ใน URL ตรงๆ (URL ถูกบันทึกลง log ของ Gateway / Vercel ได้) → ออก token ของเราเอง
  - `POST /api/gateway-token` (ต้อง login, เรียกตรงไม่ผ่าน Gateway) → JWT HS256 อายุ **5 นาที**, scope `features:read`, เซ็นด้วย env `GATEWAY_TOKEN_SECRET`
  - `GET /api/gateway/features?token=...` (ให้ Gateway เรียก) → ตรวจลายเซ็น / iss / aud / exp / scope → `loadUser(sub)` → FeatureCollection ของ group — **อ่านอย่างเดียว**
  - ทดสอบในเครื่องแล้ว: ไม่มี token / token มั่ว / key ผิด / หมดอายุ → 401, scope ผิด → 403, token ถูก → 200 ได้ feature ของ group จริง
- ✅ เว็บ (`lib/orycaGateway.ts` ต่อจากปุ่มของเพื่อน): กดปุ่ม → ขอ token จาก `/api/gateway-token` → เรียก Gateway (`Authorization: Bearer <ORYCA>` + `?token=`) → วาดเป็นชั้นสีม่วง จุด/เส้น/พื้นที่ (เปิด/ปิดได้, ดูอย่างเดียว)
  - 401 จาก Gateway → ต่ออายุ ORYCA token แล้วยิงซ้ำครั้งเดียว / 401 จาก server เรา (body มีแค่ `detail`) → ขึ้นข้อความของ server ไม่ยิงซ้ำ / 403 / 404 / 429 → ข้อความไทย
  - env เปลี่ยนชื่อเป็น `ORYCA_GATEWAY_URL` (ชื่อเดิม `ORYCA_POINTS_URL` ยังใช้ได้)
- 🚧 ตีความว่า **การสร้าง/แก้/ลบต้องผ่าน Gateway ด้วย** (2026-12-23) → token เขียน: อายุ 60 วินาที, ใช้ครั้งเดียว, ผูก method + path + hash ของ body / token อ่าน: 5 นาที, GET เท่านั้น — ตรวจที่ plugin `auth` จุดเดียว (ไม่ต้องมี API ซ้ำ)
  - ✅ Gateway รับ path ที่มีตัวแปร (`/features/42`) ได้ / ลงทะเบียน POST·PATCH·DELETE ได้ / โควตาปรับเองได้ (ถามแล้ว)
  - ⬜ **ยังไม่รู้: body ถูกส่งต่อครบไหม + CORS preflight ของ PATCH/DELETE + `Content-Type: application/json` ผ่านไหม** → ทดสอบด้วย `/api/demo/echo` (ข้างล่าง)
  - ❌ ทดสอบ 2026-12-23: **CORS ของ Gateway ไม่อนุญาต header ที่ตั้งชื่อเอง** (`X-Test` → "not allowed by Access-Control-Allow-Headers" ทุก method) → ส่ง token ผ่าน header เช่น `X-Supabase-Token` จาก browser ไม่ได้ ต้องใช้ `?token=`
- ✅ ทดสอบผ่าน Gateway 2026-12-23 (Service `test2`, path `/feature` + `/feature/{id}`, Upstream = echo):
  - GET 200 / **POST 200 body ครบ 80/80 bytes + sha256 ตรง** (Gateway ไม่แก้ body) / **DELETE `/feature/42` → upstream ได้ `/api/demo/echo/42`** (แทนค่า `{id}` ใน Upstream URL ให้) / PATCH 405 `METHOD_NOT_ALLOWED` (Console ไม่มี PATCH)
  - CORS ผ่านทุก method รวม `Content-Type: application/json` — ติดแค่ header ที่ตั้งชื่อเอง
  - → **การเขียนผ่าน Gateway ทำได้** (POST / PUT / DELETE) แผน token เขียน (ผูก method + path + hash ของ body) ใช้ได้
  - ⬜ ยังไม่ได้ดู: `token` ใน query มาถึงไหม / Gateway เติม header อะไรให้ upstream
- ⬜ ทดสอบด้วย endpoint สะท้อน request `ALL /api/demo/echo` และ `/api/demo/echo/*` (`routes/demo.ts`, ชั่วคราว — ทดสอบเสร็จลบทิ้ง)
  - ตอบ method / path / ชื่อ query / ชื่อ header / ขนาด + sha256 ของ body (ค่าลับซ่อน โชว์ค่าจริงแค่ `x-test`, `?test=`, content-type, user-agent, origin)
  - deploy → Console: Service Upstream = `<URL ของ Vercel>/api/demo/echo` ลงทะเบียน GET, POST, PATCH `/{id}`, DELETE `/{id}` (+ header ค่าคงที่ `X-Test: hello` ถ้าอยากรู้ว่าช่อง header ทำงานแบบไหน)
  - ยิงจาก DevTools บน localhost:5173 หลัง Login with ORYCA (โค้ดทดสอบใน `docs/gateway-echo-test.js`) แล้วดู: method/path ตรงไหม, `token` มาถึงไหม, `bytes` และ `sha256` ตรงกับที่ส่งไหม (`hashOK`), มี error CORS ใน Console ไหม, header อะไรที่ Gateway เติมมา
- ⬜ **แผนถัดไป (ทำใน session ใหม่): เว็บเรียก API ทั้ง 17 path ผ่าน Gateway** เมื่อ Login with ORYCA — แผนเต็ม: [`docs/gateway-plan.md`](docs/gateway-plan.md) (token อ่าน 5 นาที / token เขียน 60 วิ ใช้ครั้งเดียว ผูก method+path+body, ตรวจที่ plugin `auth`, PATCH เรียกตรงไปก่อน)
- ✅ ตั้ง `GATEWAY_TOKEN_SECRET` ใน `.env` + Vercel แล้ว redeploy (2026-12-23)
- ⬜ ใน Console: Service ใหม่ Upstream = `<URL ของ Vercel>/api/gateway/features` + เพิ่ม `token` ในตาราง Parameters → ใส่ URL ของ Service ใน `ORYCA_GATEWAY_URL`
- ⬜ ทดสอบผ่าน Gateway จริง: token ถึง server ครบไหม (ถ้าได้ "ต้องแนบ token" = Gateway ไม่ได้ส่ง `token` ต่อ)

## เฟส 4 — Package ระดับ Application 🚧

> ทำก่อนเฟส 3 (เพื่อนรับเฟส 3) — ส่วนที่ต้องมีการเรียก Gateway รอเฟส 3

ให้สิทธิ์ได้ 2 ทาง (docs: แพ็กเกจ / OIDC Clients / กลุ่ม): (1) สมาชิกของแพ็กเกจ = รายผู้ใช้/กลุ่ม (2) ช่อง **แพ็กเกจ** ใน OIDC Client = ผู้ใช้ที่ล็อกอินผ่านแอปได้สิทธิ์นี้ → เลือกทาง 2 (ตรงโจทย์ ไม่ต้องใช้กลุ่ม)

- ✅ ตั้ง Package ที่ OIDC Client ของแอป (ทาง 2) (2026-12-22)
- ⬜ ใส่เซอร์วิสเข้าแพ็กเกจ + ตั้งราคา / rate limit ราย path (รอเซอร์วิสจากเฟส 3) — ไม่มีเซอร์วิสในแพ็กเกจ = `403 PACKAGE_ACCESS_DENIED`
- ⬜ ทดสอบเมื่อโควตาเต็ม — เว็บต้องแจ้งเตือนผู้ใช้ ไม่ใช่เงียบ: `429 TOO_MANY_REQUESTS` (+ `Retry-After`), `402 INSUFFICIENT_CREDITS`, `403 PACKAGE_ACCESS_DENIED` (ตกลงกับเพื่อนว่าใครเขียนส่วนแสดง error ใน client ของ Gateway)
- ⬜ ดูยอดใช้งาน (แพ็กเกจ ⋮ → การใช้งาน) แล้วจดข้อสังเกต
- ❓ docs บอกว่าแพ็กเกจที่ Client "ให้" สิทธิ์ตอนล็อกอิน แต่ที่เจอจริง: บัญชีที่ไม่มีสิทธิ์ในแพ็กเกจล็อกอินไม่ได้ (`access_denied`) — docs ไม่ได้เขียนไว้ ถามพี่เลี้ยง / ใส่ feedback

## เฟส 5 — Deploy + นำเสนอ ⬜

- ⬜ `vercel.json` rewrite `/auth/callback` → `index.html`
- ⬜ เพิ่ม redirect URI ของ production ใน ORYCA Console
- ⬜ ตั้ง env ORYCA_* + `GATEWAY_TOKEN_SECRET` ใน Vercel
- ⬜ ทดสอบ login + Gateway บน URL จริง
- ⬜ เปิด PR `feat/oryca-login` → `main`
- ⬜ เตรียม presentation: flow ของ OIDC, การต่อ Gateway, demo, ข้อสังเกตเกี่ยวกับ ORYCA

---

## งานคู่ขนาน (ตลอดโครงการ)

- 🚧 **Feedback Discord รายวัน** (ก่อนเลิกงาน 3–5 บรรทัด): วันที่ / วันนี้ทำ / ติด-งงตรงไหน / error (ลิงก์ Jam) / ข้อสงสัย
- 🚧 **รายสัปดาห์** (วันศุกร์หรือวันนำเสนอ): สัปดาห์ที่ / ความคืบหน้า / มุมมองคนใช้ + เทียบ gateway เจ้าอื่น / ข้อสงสัยค้าง / ชอบ 3 ข้อ / อยากให้ปรับ 3 ข้อ / error / คะแนนความง่าย 1–10 + เหตุผล
- 🚧 เจอ error → อัด jam.dev ทุกครั้ง แนบ: ทำอะไร / เห็นอะไร / ควรเป็นอะไร
- 🚧 จดข้อสังเกต: ใช้ง่าย/งงตรงไหน, คู่มือขาดอะไร (เช่น หาเมนูลงทะเบียนแอปไม่เจอตอนแรก, หัวข้อ 4.1–4.3 เป็นรูปล้วน)

## เรื่องที่ต้องจัดการ / ข้อสงสัยค้าง

- ℹ️ ORYCA ตอบ `access_denied` "user has no access to this application" = บัญชีไม่อยู่ใน Package ที่ผูกกับแอป (เคยเกิด 2026-12-22 เพราะมีคนเพิ่ม Package) — หน้า callback แสดงข้อความ "ยังไม่ได้รับสิทธิ์" แล้ว

- ✅ เอาระบบ telemetry (OpenTelemetry) ออกจาก server แล้ว (2026-12-23) — ใช้วิธีติดตั้งอื่นแทน
- ⚠️ **ingest key ของ OTEL อยู่ใน `.env.example` บน `main` (ขึ้น git แล้ว)** → ลบโค้ดแล้วแต่ key ยังอยู่ในประวัติ git → revoke key นั้น
- ❓ Gateway: query ที่ key ไม่อยู่ในตาราง Parameters ถูกส่งต่อไหม (ใส่ `token` ในตารางไว้ก่อนกันพลาด)
- ✅ Gateway เปิด CORS ให้ localhost:5173 เรียกจาก browser ได้ (2026-12-22)
- 📝 **feedback รายสัปดาห์ (Gateway ฝั่ง upstream)** เจอ 2026-12-23:
  - **HTTP Method ในการ์ด path ไม่มี PATCH** (มีแค่ GET / POST / PUT / DELETE) → API ที่แก้แบบส่งเฉพาะส่วนที่เปลี่ยน (JSON Merge Patch, RFC 7396) เปิดผ่าน Gateway ไม่ได้ — ควรเพิ่ม PATCH (และ HEAD / OPTIONS)
    ทางเลี่ยงที่ยังไม่ทำ (ตัดสินใจรอ): POST + `?_method=PATCH` แล้ว server แปลงเป็น PATCH ที่ทางเข้า (header `X-HTTP-Method-Override` ใช้ไม่ได้เพราะติด CORS)
  - **CORS ไม่อนุญาต header ที่ตั้งชื่อเอง** (`Access-Control-Allow-Headers`) → client ส่งข้อมูลเสริมผ่าน header ไม่ได้ ควรให้ผู้ให้บริการตั้ง header ที่อนุญาตได้
  - **Gateway ไม่ส่ง `Authorization` และไม่ส่งตัวตนผู้ใช้ให้ upstream** → upstream รู้ไม่ได้ว่าใครเรียก ต้องทำ token เองใส่ใน URL; Gateway เจ้าอื่น (Kong `X-Consumer-*`, AWS authorizer context, Google IAP signed header) ส่งให้ upstream
- ❓ ชื่อเมนูลงทะเบียนแอป OIDC ใน Console (ยังไม่ยืนยัน)
