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
| 4 | Package ระดับ Application | ⬜ |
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
- ⏭️ แก้ `.env.example` (ใส่ `OTEL_*` / คอมเมนต์ Supabase กลับ) — ข้าม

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

## เฟส 3 — เรียก API ผ่าน ORYCA Gateway ⬜

### API ที่จะใส่ / ไม่ใส่ใน Service ของ ORYCA (ข้อเสนอ — รอยืนยันกับพี่เลี้ยง)

ข้อจำกัดของ Gateway ที่ใช้คัด (ยืนยันแล้ว 2026-12-16):
1. ลงทะเบียนเป็น **ราย path** แต่ละ path มี Upstream URL ของตัวเอง เอกสารไม่พูดถึง wildcard → path ที่มี `:id` หรือ `{z}/{x}/{y}` ทำไม่ได้
2. query param ในตาราง Parameters เป็น **ค่าคงที่** ผู้ใช้ส่งค่าอื่นมาก็ไม่เปลี่ยน → อยากได้ตัวกรองต่างกันต้องแยก path
3. ทุก request นับยอดเข้า **Package ของแอป** (เฟส 4) → อะไรที่ยิงถี่มากจะทำให้โควตาหมดเร็ว
4. เรียกได้ด้วย access_token ของผู้ใช้บริการเท่านั้น → ต้อง login ORYCA ก่อน (เฟส 2)

**✅ ใส่**

| path ใน Gateway | Upstream | เหตุผล |
|---|---|---|
| `/health` | `GET /api/health` ของเรา | path คงที่ ไม่ต้องใช้ token ของเรา ตอบเร็ว → ใช้ทดสอบ Gateway ครั้งแรก (token, CORS, การนับยอด) ก่อนต่อของจริง |
| `/quakes/day` | USGS `…/summary/all_day.geojson` | ตอบเป็น **GeoJSON** วาดบนแผนที่ได้เลย, path คงที่, ไม่ต้องใช้ key, ข้อมูลเปลี่ยนจริง (ดูสดได้) → ตรงกับโจทย์ "เรียก API ผ่าน Gateway แล้วแสดงบนแผนที่" |
| `/quakes/week-m45` | USGS `…/summary/4.5_week.geojson` | ตัวกรองต่างกัน (ขนาด ≥4.5 ใน 7 วัน) → ใช้สาธิตข้อจำกัดข้อ 2 ว่าต้องแยก path |
| `/features` (ถ้าทำได้) | `GET /api/features` ของเรา | อ่านอย่างเดียว ได้ FeatureCollection ทั้ง group ใน path เดียว — แต่ API เราตรวจ token ของ Supabase อยู่ ต้องเพิ่มให้รับ access_token ของ ORYCA ด้วย (ตรวจด้วย `jose` แล้วหาบัญชีจาก `oryca_identities`) และต้องรู้ก่อนว่า Gateway ส่ง header `Authorization` ต่อให้ upstream ไหม |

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

- ⬜ ยืนยันรายการด้านบนกับพี่เลี้ยง แล้วหาบัญชีผู้ใช้บริการที่ได้สิทธิ์ผ่านแพ็กเกจ (บัญชี admin เรียกจากโค้ดไม่ได้ → 403 `PROVIDER_CONSOLE_ONLY`)
- ⬜ ลงทะเบียน `/health` ก่อน → ทดสอบ token / CORS / การนับยอด
- ⬜ ทดลองว่า query ที่ไม่มีในตาราง Parameters และ header `Authorization` ถูกส่งต่อให้ upstream ไหม (ยังไม่รู้ — ผลตัดสินว่า `/features` กับการค้นหาทำได้ไหม)
- ⬜ ลงทะเบียน `/quakes/day`, `/quakes/week-m45` (และ `/features` ถ้าทำได้)
- ⬜ เว็บเรียก Gateway ด้วย `Authorization: Bearer <ORYCA access_token>` (ถ้า Gateway ไม่เปิด CORS → ผ่าน proxy ของ Elysia)
- ⬜ แปลงผลเป็น GeoJSON แล้ววาดเป็น layer บนแผนที่ (แยกจาก layer ของผู้ใช้, เปิด/ปิดได้)
- ⬜ รับมือ token หมดอายุ (ต่ออายุแล้วยิงซ้ำ) / 401 / 403 / 429

## เฟส 4 — Package ระดับ Application ⬜

- ⬜ ตั้ง Package ที่แอปตอนลงทะเบียนใน Console (ผู้ใช้ทุกคนได้สิทธิ์เท่ากัน, นับยอดรวมที่แอป)
- ⬜ ทดสอบเมื่อโควตาเต็ม — เว็บต้องแจ้งเตือนผู้ใช้ ไม่ใช่เงียบ
- ⬜ ดูยอดใช้งานใน Console แล้วจดข้อสังเกต

## เฟส 5 — Deploy + นำเสนอ ⬜

- ⬜ `vercel.json` rewrite `/auth/callback` → `index.html`
- ⬜ เพิ่ม redirect URI ของ production ใน ORYCA Console
- ⬜ ตั้ง env ORYCA_* ใน Vercel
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

- ⚠️ **ingest key ของ OTEL อยู่ใน `.env.example` บน `main` (ขึ้น git แล้ว)** → revoke/สร้าง key ใหม่ แล้วเก็บไว้ใน `.env` เท่านั้น
- ❓ Gateway: query ที่ key ไม่อยู่ในตาราง Parameters ถูกส่งต่อไหม
- ❓ Gateway เปิด CORS ให้เรียกจาก browser ตรงๆ ไหม
- ❓ ชื่อเมนูลงทะเบียนแอป OIDC ใน Console (ยังไม่ยืนยัน)
