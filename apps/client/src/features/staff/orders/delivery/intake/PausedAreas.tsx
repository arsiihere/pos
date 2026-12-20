import { useEffect } from 'react';
import { useDeliveryBoard } from '../board/DeliveryBoard';

// ⚠️ 12 v1.6 §8 (QA item 8, owner 2026-12-20; DR-5): the order screen's delivery arm reads Q1 `paused_areas` (the
// board's read, refetched on `delivery_board_changed`) so the area picker marks a paused area and refuses it; the hub
// still refuses `409 DELIVERY_AREA_PAUSED` (a pause set after the read).
export function PausedAreasFeed({ onChange }: { onChange(paused: ReadonlyMap<string, number>): void }) {
  const { data } = useDeliveryBoard();
  const key = JSON.stringify(data?.paused_areas ?? []);
  useEffect(() => {
    onChange(new Map((JSON.parse(key) as Array<{ area_id: string; until_ms: number }>).map((a) => [a.area_id, a.until_ms])));
  }, [key, onChange]);
  return null;
}
