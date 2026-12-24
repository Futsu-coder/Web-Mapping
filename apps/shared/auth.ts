// กติกาบัญชีผู้ใช้ที่ใช้ร่วมกัน — บัญชีสร้างจาก ORYCA เท่านั้น (routes/oryca.ts ตั้ง username ให้ผ่านกติกานี้)

/** a-z 0-9 _ ยาว 3–20 ตัว (ตรวจ "ห้ามเป็นตัวเลขล้วน" แยกด้วย isValidUsername) */
const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

/** ห้ามเป็นตัวเลขล้วน เพราะช่องเชิญถือว่าตัวเลขล้วนคือ UserID */
export const isValidUsername = (username: string) => USERNAME_PATTERN.test(username) && !/^[0-9]+$/.test(username);

// Supabase Auth ต้องใช้อีเมล → แปลง username เป็นอีเมลภายใน (โดเมน example.com สงวนไว้ ไม่มีอยู่จริง ไม่มีการส่งเมล)
export const emailOf = (username: string) => `${username}@users.example.com`;
