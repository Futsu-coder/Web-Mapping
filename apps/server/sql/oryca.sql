-- บัญชีที่ login ผ่าน ORYCA — รันใน Supabase SQL Editor หลัง `bun run db:push` (รันซ้ำได้)
-- เขียน/อ่านผ่าน API เท่านั้น → เปิด RLS โดยไม่มี policy (หน้าเว็บอ่านตารางนี้ตรงๆ ไม่ได้)
alter table public.oryca_identities enable row level security;
