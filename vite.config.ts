import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // อ่าน .env ที่ root (ทุกชื่อ) แต่ส่งให้หน้าเว็บเฉพาะค่าที่เขียนชื่อไว้ใน exposed เท่านั้น
  // SUPABASE_SECRET_KEY (และ secret อื่นในอนาคต) ห้ามหลุดมาฝั่งเว็บเด็ดขาด — จึงไม่ใช้ envPrefix
  const env = { ...loadEnv(mode, import.meta.dirname, ''), ...process.env }
  const exposed = {
    VITE_SUPABASE_URL: env.VITE_SUPABASE_URL ?? env.SUPABASE_URL ?? '',
    VITE_SUPABASE_ANON_KEY: env.VITE_SUPABASE_ANON_KEY ?? env.SUPABASE_ANON_KEY ?? '',
    // Login ผ่าน ORYCA (Public client + PKCE) — ไม่มีความลับ ส่งให้เว็บได้
    VITE_ORYCA_DISCOVERY_URL: (env.ORYCA_DISCOVERY_URL ?? '').trim(),
    VITE_ORYCA_ISSUER: (env.ORYCA_ISSUER ?? '').trim(),
    VITE_ORYCA_CLIENT_ID: (env.ORYCA_CLIENT_ID ?? '').trim(),
    // ORYCA_POINTS_URL = ชื่อเดิม (ยังใช้ได้)
    VITE_ORYCA_GATEWAY_URL: (env.ORYCA_GATEWAY_URL || env.ORYCA_POINTS_URL || '').trim(),
    // URL ของ Service ใน Gateway ถึง BasePath — ตั้งแล้ว request ของคนที่ login ผ่าน ORYCA วิ่งผ่าน Gateway (lib/gateway.ts)
    VITE_ORYCA_GATEWAY_BASE_URL: (env.ORYCA_GATEWAY_BASE_URL ?? '').trim(),
  }

  return {
    root: 'apps/web',
    envDir: import.meta.dirname,
    define: Object.fromEntries(
      Object.entries(exposed).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)]),
    ),
    resolve: { alias: { '@': path.resolve(import.meta.dirname, 'apps/web/src') } },
    plugins: [react(), tailwindcss()],
    server: {
      // redirect URI ที่ลงทะเบียนใน ORYCA ผูกกับพอร์ตนี้ — พอร์ตไม่ว่างให้ error แทนการย้ายไป 5174 เงียบๆ (login จะพัง)
      port: 5173,
      strictPort: true,
      // dev: ส่ง /api ต่อไปที่ Elysia (bun run dev:api)
      proxy: { '/api': 'http://localhost:3000' },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
  }
})
