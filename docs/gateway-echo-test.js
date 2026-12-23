// ทดสอบว่า ORYCA Gateway ส่งอะไรต่อให้ upstream บ้าง (คู่กับ /api/demo/echo ใน apps/server/src/routes/demo.ts)
// วิธีใช้: Login with ORYCA บน localhost:5173 → เปิด DevTools > Console → วางทั้งไฟล์แล้วกด Enter
//   → กล่องถาม URL: วาง URL ของ path /features ที่ Console แสดง (https://<ORYCA host>/gateway/api/resources/<BasePath>/features)
// ไฟล์นี้ไม่มีความลับ: URL ถามตอนรัน และอ่าน access_token ของ ORYCA จาก sessionStorage ของแถบนี้ (ไม่ได้เขียนไว้ในไฟล์)
// Service ที่ใช้ทดสอบ: path /features → Upstream <URL ของ Vercel>/api/demo/echo
//                     path /features/{id} → Upstream <URL ของ Vercel>/api/demo/echo/{id}

(async () => {
  const GATEWAY = window.prompt("URL ของ path /features ใน Gateway")?.trim().replace(/\/+$/, "");
  if (!GATEWAY) return console.error("ไม่ได้ใส่ URL");
  const key = Object.keys(sessionStorage).find((k) => k.startsWith("oidc.user:"));
  if (!key) return console.error("ยังไม่ได้ Login with ORYCA ในแถบนี้");
  const orycaToken = JSON.parse(sessionStorage.getItem(key)).access_token;

  const body = JSON.stringify({ type: "Feature", properties: { name: "ทดสอบ ภาษาไทย" } });
  const bytes = new TextEncoder().encode(body);
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const cases = [
    ["GET", "?test=hi&token=fake-token-123"],
    ["POST", "?token=fake-token-123", body],
    ["PATCH", "/42?token=fake-token-123", body],
    ["DELETE", "/42?token=fake-token-123"],
  ];

  for (const [method, path, payload] of cases) {
    try {
      const res = await fetch(GATEWAY + path, {
        method,
        body: payload,
        // ไม่ส่ง header ที่ตั้งชื่อเอง (เช่น X-Test): ทดสอบแล้ว 2026-12-23 CORS ของ Gateway ไม่อนุญาต → ยิงไม่ออกเลย
        headers: {
          Authorization: `Bearer ${orycaToken}`,
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        // ไม่ใช่ JSON = ไม่ใช่ error ของ Gateway (Gateway ตอบ { code, status, detail } เสมอ) → น่าจะมาจาก upstream / Vercel
      }
      console.group(`${method} ${path} → ${res.status}`);
      console.log("ที่ server ได้รับ:", data ?? `(ไม่ใช่ JSON) ${text.slice(0, 200)}`);
      // path ที่ server ได้: /api/demo/echo/42 = Gateway แทนค่า {id} ให้ / มี {id} หรือ %7Bid%7D = ไม่แทนค่า
      if (data?.path) console.log("path ที่ server ได้:", data.path);
      if (payload && data?.body) {
        console.log("bytes ส่ง/รับ:", bytes.length, "/", data.body.bytes, "| hashOK:", data.body.sha256 === hash);
      }
      console.groupEnd();
    } catch (err) {
      // TypeError: Failed to fetch ส่วนใหญ่ = ติด CORS (ดูข้อความสีแดงใน Console ประกอบ)
      console.error(`${method} ${path} → ยิงไม่สำเร็จ (น่าจะติด CORS):`, err);
    }
  }
})();
