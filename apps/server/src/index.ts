import { Elysia } from 'elysia'
import { openapi } from '@elysiajs/openapi'
import { authRoutes } from './routes/auth'
import { orycaRoutes } from './routes/oryca'
import { demoRoutes } from './routes/demo'
import { gatewayRoutes } from './routes/gateway'
import { featuresRoutes } from './routes/features'
import { groupRoutes } from './routes/groups'
import { layerPrefRoutes } from './routes/layerPrefs'
import { layerRoutes } from './routes/layers'
import { notificationRoutes } from './routes/notifications'
import { recordRoutes } from './routes/records'

// หน้า docs (/api/openapi) เปิดเฉพาะตอน dev — บน Vercel (NODE_ENV=production) ปิดไว้
// ถ้าต้องการเปิดชั่วคราว (เช่น ตอนนำเสนอ) ตั้ง ENABLE_DOCS=true
export const docsEnabled = process.env.NODE_ENV !== 'production' || process.env.ENABLE_DOCS === 'true'

const docs = docsEnabled
  ? openapi({
      documentation: {
        info: { title: 'Web Mapping API', version: '1.0.0', description: 'CRUD ข้อมูลเชิงพื้นที่ในรูปแบบ GeoJSON' }
      }
    })
  : new Elysia()

export const app = new Elysia({ prefix: '/api' })
  .use(docs)
  .get('/health', () => ({ status: 'ok' }))
  .use(authRoutes)
  .use(orycaRoutes)
  .use(demoRoutes)
  .use(gatewayRoutes)
  .use(featuresRoutes)
  .use(layerRoutes)
  .use(layerPrefRoutes)
  .use(recordRoutes)
  .use(groupRoutes)
  .use(notificationRoutes)
