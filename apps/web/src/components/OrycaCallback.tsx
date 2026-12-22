import { useEffect, useState } from "react";
import { Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { message } from "../lib/featureMeta";
import { finishOrycaLogin } from "../lib/oryca";

/** แปลง error ที่เจอบ่อยของ oidc-client-ts / ORYCA เป็นภาษาไทย ที่เหลือแสดงข้อความเดิม */
function friendly(err: unknown) {
  const msg = message(err);
  // ErrorResponse จาก ORYCA (?error=...&error_description=...)
  const { error: code, error_description: detail } = err as { error?: string; error_description?: string };
  // access_denied มี 2 แบบ: บัญชีไม่มีสิทธิ์ใช้แอป (ORYCA เด้งกลับทันทีถ้า login ค้างไว้) กับผู้ใช้กดยกเลิกเอง
  if (/no access/i.test(detail ?? ""))
    return "บัญชี ORYCA นี้ยังไม่ได้รับสิทธิ์ใช้แอปนี้ กรุณาติดต่อผู้ดูแล หรือออกจากระบบ ORYCA แล้วเข้าด้วยบัญชีอื่น";
  if (code === "access_denied") return "ยกเลิกการเข้าสู่ระบบที่หน้า ORYCA";
  if (/No matching state/i.test(msg)) return "ลิงก์นี้หมดอายุหรือถูกใช้ไปแล้ว กรุณากด Login with ORYCA ใหม่";
  if (err instanceof TypeError) return "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่";
  return msg;
}

/** หน้า /auth/callback — ORYCA ส่งกลับมาพร้อม code (หรือ error ถ้าผู้ใช้กดยกเลิก) */
export default function OrycaCallback() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    finishOrycaLogin()
      // replace: ไม่ให้กด back แล้วกลับมาหน้านี้ (code ใช้ซ้ำไม่ได้)
      .then((returnTo) => window.location.replace(returnTo))
      .catch((err) => setError(friendly(err)));
  }, []);

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4">
      {error ? (
        <div role="alert" className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border p-6 text-center">
          <TriangleAlertIcon className="mx-auto size-8 text-destructive" />
          <div className="flex flex-col gap-1">
            <h1 className="text-lg font-bold">เข้าสู่ระบบด้วย ORYCA ไม่สำเร็จ</h1>
            <p className="text-sm break-words text-muted-foreground">{error}</p>
          </div>
          <Button className="h-11" onClick={() => window.location.replace("/")}>
            กลับไปหน้าแผนที่
          </Button>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          กำลังเข้าสู่ระบบด้วย ORYCA...
        </p>
      )}
    </main>
  );
}
