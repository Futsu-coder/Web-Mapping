import { useEffect, useState } from "react";
import type { MapCtx } from "../components/MapView";
import { setOrycaPoints } from "../lib/mapLayers";
import { fetchOrycaPoints } from "../lib/orycaGateway";

type Points = GeoJSON.Feature<GeoJSON.Point>[];

/**
 * หมุดจาก ORYCA Gateway (อ่านอย่างเดียว แยกจาก items ของเรา) — โหลดเมื่อกดปุ่มเท่านั้น จะได้ไม่เปลืองโควตาของ Package
 * owner = บัญชีที่ใช้อยู่: เปลี่ยนบัญชี / ออกจากระบบ → หมุดของบัญชีเดิมหายไปเอง
 */
export function useOrycaPoints(ctx: MapCtx | null, owner: string) {
  const [data, setData] = useState<{ owner: string; points: Points } | null>(null);
  const [loading, setLoading] = useState(false);
  const points = data?.owner === owner ? data.points : null;

  useEffect(() => {
    if (ctx) setOrycaPoints(ctx.map, points ?? []);
  }, [ctx, points]);

  /** โหลดแล้วแสดง (คืนหมุดให้ไปเลื่อนกล้องต่อ) — พลาด = throw */
  const show = async () => {
    setLoading(true);
    try {
      const next = await fetchOrycaPoints();
      setData({ owner, points: next });
      return next;
    } finally {
      setLoading(false);
    }
  };

  return { visible: points !== null, loading, show, hide: () => setData(null) };
}
