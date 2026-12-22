import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import OrycaCallback from './components/OrycaCallback'
import { CALLBACK_PATH } from './lib/oryca'
import { TooltipProvider } from '@/components/ui/tooltip'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider delayDuration={300}>
      {/* ไม่มี router: หน้าเดียวนอกจากแผนที่คือหน้ารับกลับจาก ORYCA */}
      {window.location.pathname === CALLBACK_PATH ? <OrycaCallback /> : <App />}
    </TooltipProvider>
  </StrictMode>,
)
