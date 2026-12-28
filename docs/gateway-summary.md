# สรุปแนวทางเรียก service ผ่าน ORYCA Gateway

> สรุปจากการคุยวางแผน 2026-12-27 — ผู้ใช้เป็นคนตัดสินใจแนวทาง
>
> **สถานะ 2026-12-27:** เขียนโค้ดรอบแรกแล้ว (branch `feat/oryca-gateway`) — เฉพาะ `/features` ผ่าน Gateway
> ✅ ทดสอบผ่าน Gateway จริง (Upstream = cloudflared quick tunnel → localhost:3000): login ปกติ, `GET /features` ผ่าน Gateway ได้ข้อมูล + ขึ้นใน Console, สวิตช์ "ยืนยันตัวตนด้วย Token" ใช้งานได้
> ระวัง: quick tunnel เปลี่ยน URL ทุกครั้งที่รันใหม่ → Upstream เก่าได้ 530 แล้ว Gateway ตอบ 502 (browser เห็นเป็น CORS error เพราะหน้า error ของ Gateway ไม่มี header CORS)
> server: `apps/server/src/orycaToken.ts`, `auth.ts` / เว็บ: `request()` ใน `apps/web/src/api.ts`, `lib/orycaClient.ts` / env: `ORYCA_GATEWAY_BASE_URL`, `ORYCA_ACCESS_TOKEN_AUDIENCE`

## ภาพรวม

```mermaid
sequenceDiagram
    autonumber
    participant W as เว็บ (request())
    participant G as ORYCA Gateway
    participant A as API: auth.ts
    participant R as route เดิม

    Note over W: base URL จาก .env + ต่อ path เอง
    W->>G: GET/POST/PUT/DELETE <base>/features...<br/>Bearer ORYCA access_token
    G->>G: ตรวจ token + package / นับสถิติ
    G->>A: <Vercel>/api/features... (ส่ง token ต่อ)
    A->>A: ตรวจ ORYCA token (JWKS) → sub → oryca_identities → CurrentUser
    A->>R: user เดิม → สิทธิ์เดิมใช้ต่อ
    R-->>W: ผลลัพธ์ (ผ่าน Gateway) → วาดบนแผนที่
```

## ปัญหาที่เจอ

ตอนนี้ login ผ่าน ORYCA สำเร็จ และการเรียก service ใช้งานได้ปกติ แต่**ไม่ผ่าน Gateway** (เว็บเรียก `/api` ตรงด้วย Supabase token)
ถ้าเปลี่ยนไปเรียกผ่าน Gateway จะติด 2 ขั้น ต้องแก้ทั้งคู่:

1. **เว็บ**: ยังส่ง Supabase token ไป `/api` ตรง ทั้งที่จำ ORYCA access_token ไว้แล้ว (sessionStorage ผ่าน oidc-client-ts)
2. **API** (`apps/server/src/auth.ts`): รู้จักแค่ Supabase token ส่วน ORYCA access_token ไม่รู้จัก → 401

## แนวทางที่เลือก

- **API ตรวจ ORYCA access_token เอง** (resource server)
  - ใช้ JWKS verifier (`getVerifier` + `jwtVerify`) และ `findIdentity` ที่มีอยู่ใน `apps/server/src/routes/oryca.ts`
  - แยกชนิด token จาก `iss` (อ่านก่อนตรวจ แค่ใช้เลือกวิธี) → ORYCA: ตรวจลายเซ็น + iss + exp (+ aud?) → `sub` → `oryca_identities` → `loadUser` / Supabase: ทางเดิม
  - ได้ `CurrentUser` หน้าตาเดิม → route และสิทธิ์ (เจ้าของ feature / เจ้าของ group) ไม่ต้องแก้
- **เว็บสร้าง URL แบบ soft code**
  - เก็บ base URL ของ Gateway ใน `.env` เช่น `https://<oryca>/gateway/api/resources/web-mapping/v1`
  - `request()` แทน `/api` ด้วย base: `/api/features/42` → `<base>/features/42`
  - path ที่ลงทะเบียนใน Gateway ต้องชื่อตรงกับ API เป๊ะ / Upstream = `<URL ของ Vercel>/api/<path เดียวกัน>`
  - ไม่ได้ตั้ง env → เรียก `/api` ตรงแบบเดิม (แอปไม่พัง)
- **Supabase token ยังต้องเก็บไว้** สำหรับ Realtime (WebSocket ตรงไป Supabase + RLS) และสถานะ login

### กรณีผิดพลาด

```mermaid
sequenceDiagram
    autonumber
    participant W as เว็บ
    participant OC as oidc-client-ts
    participant G as Gateway
    participant AU as API: auth.ts

    Note over W,AU: ① token หมดอายุ (15 นาที)
    W->>G: Bearer access_token (หมดอายุ)
    G-->>W: 401
    W->>OC: signinSilent() ใช้ refresh_token
    OC-->>W: access_token ใหม่
    W->>G: ยิงซ้ำ 1 ครั้ง → 200

    Note over W,AU: ② ไม่มีสิทธิ์ใน package / quota หมด
    W->>G: Bearer access_token
    G-->>W: 403 / 429 → แสดงข้อความ ไม่ยิงซ้ำ

    Note over W,AU: ③ token ถูกแต่ไม่มีบัญชีในระบบเรา
    W->>G: Bearer access_token
    G->>AU: ส่งต่อ
    AU-->>W: 401 "ไม่พบบัญชีผู้ใช้"
```

หมายเหตุ: `request()` ตอนนี้เจอ 401 แล้ว `signOut()` ทันที — ต้องเปลี่ยนเป็นต่ออายุแล้วยิงซ้ำก่อน

## กฎที่ตั้งไว้

1. endpoint ของ ORYCA เอง (discovery, authorize, token, JWKS, end_session) **เรียกตรง** ไม่ลงทะเบียนใน Gateway
2. `/api/auth/oryca` **เรียกตรง** — เป็นขั้นตอนแลก id_token เป็น session ทำครั้งเดียวตอน login ไม่ใช่การเรียก service (ป้องกันตัวเองด้วยการตรวจ id_token อยู่แล้ว)
3. **PATCH ปล่อยไว้ก่อน** — ยังเรียก `/api` ตรง (Gateway ไม่รองรับ PATCH, ทดสอบแล้วได้ 405) → Gateway ไม่นับ, ต้องใส่ในตาราง endpoint

4. **layer / ตารางย่อย / แถวของตารางย่อย ยังไม่เข้า Gateway** (ตัดสินใจ 2026-12-27) — เหตุผล: เว็บ poll `GET /layers` + `GET /related-records` ทุก 5 วินาที (แทน Realtime) → แท็บละ ~1,440 request/ชม. กิน quota ของ package ที่ใช้ร่วมกัน และทำให้สถิติใน Console อ่านการใช้งานจริงไม่ได้ — จะนำเข้าเมื่อเปลี่ยนการ sync เป็น Realtime/ลด poll แล้ว

## ภาพผลลัพธ์ที่ต้องการ

ใส่ path ของ Gateway ไว้ใน `.env` ให้ระบบต่อท้ายเอง และเมื่อสร้าง feature ต้องมีบันทึกใน Console ของ ORYCA ว่า path นี้ถูกเรียก

```mermaid
sequenceDiagram
    autonumber
    participant E as .env
    participant W as เว็บ (request())
    participant G as ORYCA Gateway
    participant C as ORYCA Console
    participant A as API ของเรา

    E-->>W: ORYCA_GATEWAY_BASE_URL = https://<oryca>/gateway/api/resources/web-mapping/v1
    Note over W: กดสร้าง feature → request("/api/features")
    W->>W: แทน /api ด้วย base → .../v1/features
    W->>G: POST .../v1/features (Bearer ORYCA token)
    G->>C: +1 คำขอ: POST /features
    G->>A: POST <Vercel>/api/features
    A-->>W: 201 → feature ขึ้นแผนที่ (ผ่าน Gateway)
```

ใน Console อยากเห็นจำนวนครั้งที่เรียก features แยกตาม method — **ไม่จำเป็นต้องรู้ว่าเป็น feature ตัวไหน**

| เส้นทาง | คำขอ |
|---|---|
| `GET /features` | n ครั้ง |
| `POST /features` | n ครั้ง |
| `PUT /features/{id}` | n ครั้ง |
| `DELETE /features/{id}` | n ครั้ง |

ข้อสังเกตที่ต้องดูตอนทดสอบ:
- Console อาจแตกบรรทัดตาม id (`/features/42`, `/features/57`) — ฝั่งเราคุมไม่ได้ เช็กโดยลบ 2 ตัวที่ id ต่างกันแล้วดูว่าได้กี่บรรทัด
- Console น่าจะโชว์แค่ method + path + จำนวนครั้ง ไม่บอกรายละเอียดของ feature
- ถ้า API ตัวอื่นผ่าน Gateway ด้วย GET จาก poll ทุก 5 วินาที (`useLayerData`) จะทำให้ตัวเลขวิ่งตลอด

## ต้องเช็กก่อนลงมือ

- [x] access_token เป็น JWT (ตรวจด้วย JWKS ผ่าน) — `aud` ยังไม่รู้ค่า (ตอนนี้ไม่ตรวจ aud)
- [x] Gateway ส่ง `Authorization` ต่อให้ API (เมื่อเปิดสวิตช์ Token)
- [ ] Gateway ส่ง query ที่ไม่อยู่ในตาราง Parameters ต่อให้ไหม (`?limit=` ของ notifications)

## ข้อเท็จจริงที่ทดสอบแล้ว (2026-12-23, Upstream = echo)

- Gateway ส่ง body ต่อครบ ไม่แก้ไข
- แทนค่า `{id}` ใน Upstream URL ให้ (`/feature/42` → upstream ได้ `/.../42`)
- CORS ผ่านทุก method รวม `Content-Type: application/json` — แต่**บล็อก header ที่ตั้งชื่อเอง** (เช่น `X-Supabase-Token`)
- PATCH → 405 `METHOD_NOT_ALLOWED`

## ปัญหาที่เจอระหว่างทดสอบ + วิธีแก้ (2026-12-27)

| อาการ | สาเหตุ | แก้ |
|---|---|---|
| ลบ feature แล้วโผล่กลับมา (สลับแท็บ / รีหน้าจอ) แต่ลบซ้ำได้ 404 | **ORYCA Gateway cache ผลของ GET** → `GET /features` ได้รายการก่อนลบ | ✅ API ส่ง `Cache-Control: no-store` ทุก response (`apps/server/src/index.ts`) — Gateway เคารพ header นี้ ทดสอบแล้วลบ+รีหน้าจอไม่กลับมา / เสริม: เว็บจำ `deletedIds` กรองตอน `listFeatures` |
| สร้าง feature แล้ว Console ไม่นับ POST | (สมมติฐาน) token หมดอายุโดยไม่ได้ต่ออายุ → เดิมหลุดไปเรียก `/api` ตรงเงียบๆ | ✅ แจ้ง error แทน (`orycaAccessToken` คืน none/expired/ok) — ยังไม่ทำ "ต่ออายุก่อน" |
| Gateway 502 (browser เห็นเป็น CORS error) | Upstream ผิด: URL tunnel เปลี่ยน / พิมพ์ `.co` แทน `.com` | แก้ Upstream ใน Console |
| API 500 `peekIssuer is not defined` | `bun --hot` ค้างโค้ดรุ่นกลางทางหลังเพิ่มไฟล์ใหม่ | รีสตาร์ต `bun run dev` |

## พักไว้คุยทีหลัง

- API ตัวอื่นๆ (รวมเรื่อง poll ทุก 5 วินาทีที่กิน quota ของ package)
- วิธีจัดการ PATCH
- Console แยกบรรทัดตาม id ไหม (ดูตอนทดสอบ)
- ORYCA token อยู่ใน sessionStorage → แท็บใหม่ไม่มี token
- API จะยังรับ Supabase token ต่อไหม (ถ้ารับ = ยิง `/api` ตรงข้าม Gateway ได้)
- upstream ตอน dev: tunnel จาก localhost หรือ Vercel
- ผู้ใช้ login ปกติ (อีเมล/รหัส) ไม่มี ORYCA token → Gateway ติดตามไม่ได้ ต้องให้เหตุผลในตาราง endpoint ถ้ายังเปิดไว้
