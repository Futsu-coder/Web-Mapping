import { useState } from "react";
import { KeyRoundIcon, Loader2Icon, LogInIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { message } from "../lib/featureMeta";
import { oryca, startOrycaLogin } from "../lib/oryca";
import { supabase } from "../lib/supabase";

const NETWORK_ERROR = "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่";

/**
 * หน้าต่างเข้าสู่ระบบ — ผ่าน ORYCA อย่างเดียว (ไม่มีชื่อผู้ใช้/รหัสผ่านของเราแล้ว)
 * เพราะ API ต้องถูกเรียกผ่าน ORYCA Gateway ซึ่งต้องใช้ access_token ของ ORYCA (docs/gateway-plan.md)
 * บัญชีของเราถูกสร้างให้อัตโนมัติตอน login ครั้งแรก (routes/oryca.ts)
 */
export default function AuthDialog({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = Boolean(oryca && supabase);

  // ออกจากเว็บไปหน้า login ของ ORYCA — ถ้าสำเร็จหน้านี้จะถูกแทนที่ จึงไม่ต้อง setBusy(false)
  const loginWithOryca = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await startOrycaLogin();
    } catch (err) {
      setError(err instanceof TypeError ? NETWORK_ERROR : message(err));
      setBusy(false);
    }
  };

  return (
    // Radix Dialog จัดการ Esc / focus trap / ปิดเมื่อกดพื้นหลังให้
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100%-1.5rem)] gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-[26.25rem]">
        <DialogHeader className="items-center px-6 pt-6 pb-2 text-center sm:text-center">
          <div className="mb-2 grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <LogInIcon className="size-6" />
          </div>
          <DialogTitle className="text-xl font-bold">เข้าสู่ระบบ</DialogTitle>
          <DialogDescription className="text-xs">
            เข้าสู่ระบบด้วยบัญชี ORYCA เพื่อจัดการและบันทึกข้อมูลเชิงพื้นที่ของคุณ — เข้าครั้งแรกระบบสร้างบัญชีให้อัตโนมัติ
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 p-6 pt-5">
          {!ready && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              ยังไม่ได้ตั้งค่า {!supabase ? "Supabase (SUPABASE_URL / SUPABASE_ANON_KEY)" : "ORYCA (ORYCA_DISCOVERY_URL / ORYCA_CLIENT_ID)"} จึงยังเข้าสู่ระบบไม่ได้
            </p>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <TriangleAlertIcon className="size-4.5 shrink-0 text-red-600" />
              <div className="flex-1 leading-relaxed">
                <span className="font-medium">เข้าสู่ระบบไม่สำเร็จ:</span> {error}
              </div>
            </div>
          )}

          <Button className="h-11" disabled={busy || !ready} onClick={loginWithOryca} autoFocus>
            {busy ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <KeyRoundIcon data-icon="inline-start" />}
            {busy ? "กำลังไปหน้า ORYCA..." : "Login with ORYCA"}
          </Button>

          <DialogFooter className="flex-row items-center justify-end gap-3 border-t pt-4 sm:justify-end">
            <Button type="button" variant="ghost" className="h-11" onClick={onClose}>
              ยกเลิก
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
