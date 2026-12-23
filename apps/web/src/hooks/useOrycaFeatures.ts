import { useEffect, useState } from "react";
import type { MapCtx } from "../components/MapView";
import { setOrycaFeatures } from "../lib/mapLayers";
import { fetchOrycaFeatures } from "../lib/orycaGateway";

/**
 * ข้อมูลจาก ORYCA Gateway (อ่านอย่างเดียว แยกจาก items ของเรา) — โหลดเมื่อกดปุ่มเท่านั้น จะได้ไม่เปลืองโควตาของ Package
 * owner = บัญชีที่ใช้อยู่: เปลี่ยนบัญชี / ออกจากระบบ → ข้อมูลของบัญชีเดิมหายไปเอง
 */
export function useOrycaFeatures(ctx: MapCtx | null, owner: string) {
  const [data, setData] = useState<{ owner: string; features: GeoJSON.Feature[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const features = data?.owner === owner ? data.features : null;

  useEffect(() => {
    if (ctx) setOrycaFeatures(ctx.map, features ?? []);
  }, [ctx, features]);

  /** โหลดแล้วแสดง (คืนข้อมูลให้ไปเลื่อนกล้องต่อ) — พลาด = throw */
  const show = async () => {
    setLoading(true);
    try {
      const next = await fetchOrycaFeatures();
      setData({ owner, features: next });
      return next;
    } finally {
      setLoading(false);
    }
  };

  return { visible: features !== null, loading, show, hide: () => setData(null) };
}
