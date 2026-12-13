"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  type DragEndEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useState, useTransition } from "react";
import { InfoTip } from "@/components/info-tip";
import { buttonClasses } from "@/components/pill-button";
import { StatusBadge } from "@/components/status-badge";
import type { Lang } from "@/lib/language";
import { savePackNameOrder } from "@/server/pack-names/actions";

export type SortablePackName = {
  id: string;
  nameTh: string;
  nameJa: string;
  isActive: boolean;
  productCount: number;
};

const text = {
  th: {
    order: "ลำดับ (Order)",
    name: "ชื่อ (Name)",
    products: "สินค้า (Products)",
    status: "สถานะ (Status)",
    active: "ใช้งาน (Active)",
    inactive: "ปิดใช้งาน (Inactive)",
    edit: "แก้ไข (Edit)",
    drag: "ลากเพื่อเรียงลำดับ (Drag to reorder)",
    info: "ลากแถวด้วยไอคอนด้านซ้ายเพื่อจัดลำดับ ลำดับนี้ใช้ในรายการเลือกหน่วยสินค้าของสินค้า หรือโฟกัสไอคอนแล้วกดปุ่มเว้นวรรค และลูกศรขึ้น/ลง (Drag a row by the handle to change the order. It is also the order in the pack name list on the product form. Or focus the handle and use Space and the arrow keys)",
    saving: "กำลังบันทึกลำดับ… (Saving the order…)",
  },
  ja: {
    order: "並び順 (Order)",
    name: "名前 (Name)",
    products: "商品 (Products)",
    status: "状態 (Status)",
    active: "有効 (Active)",
    inactive: "無効 (Inactive)",
    edit: "編集 (Edit)",
    drag: "ドラッグして並べ替え (Drag to reorder)",
    info: "左のハンドルで行をドラッグして並べ替えます。この順番は商品フォームのパック名選択にも使われます。ハンドルにフォーカスしてスペースと矢印キーでも操作できます (Drag a row by the handle to change the order. It is also the order in the pack name list on the product form. Or focus the handle and use Space and the arrow keys)",
    saving: "並び順を保存中… (Saving the order…)",
  },
} as const;

function Row({
  packName,
  lang,
  disabled,
}: {
  packName: SortablePackName;
  lang: Lang;
  disabled: boolean;
}) {
  const t = text[lang];
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: packName.id, disabled });

  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`${packName.isActive ? "" : "bg-slate-50 text-slate-400"} ${
        isDragging ? "relative z-10 bg-white shadow-lg" : ""
      }`}
    >
      <td className="w-14 px-4 py-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          aria-label={t.drag}
          title={t.drag}
          disabled={disabled}
          {...attributes}
          {...listeners}
          // touch-none lets a finger drag the row instead of scrolling the page.
          className="grid size-8 cursor-grab touch-none place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/25 active:cursor-grabbing disabled:cursor-not-allowed"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true">
            <circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" />
            <circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" />
            <circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" />
          </svg>
        </button>
      </td>
      <td className="px-3 py-2">
        <p className="font-semibold">{lang === "th" ? packName.nameTh : packName.nameJa}</p>
        <p className="text-xs text-slate-500">{lang === "th" ? packName.nameJa : packName.nameTh}</p>
      </td>
      <td className="px-3 py-2 text-right">{packName.productCount}</td>
      <td className="px-3 py-2">
        <StatusBadge active={packName.isActive} labels={{ active: t.active, inactive: t.inactive }} />
      </td>
      <td className="px-3 py-2 text-right">
        <Link href={`/pack-names/${packName.id}`} className={buttonClasses("primary")}>{t.edit}</Link>
      </td>
    </tr>
  );
}

// The packName table. Rows are rearranged by dragging; the new order is saved as soon
// as the row is dropped, and put back if saving fails.
export function SortablePackNames({
  lang,
  initial,
}: {
  lang: Lang;
  initial: SortablePackName[];
}) {
  const t = text[lang];
  const [items, setItems] = useState(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSaving] = useTransition();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const previous = items;
    const from = previous.findIndex((item) => item.id === active.id);
    const to = previous.findIndex((item) => item.id === over.id);
    if (from < 0 || to < 0) return;
    const next = arrayMove(previous, from, to);
    setItems(next);
    setMessage(null);
    startSaving(async () => {
      try {
        const result = await savePackNameOrder(next.map((item) => item.id));
        if (result.status !== "success") setItems(previous);
        setMessage({ ok: result.status === "success", text: result.message });
      } catch {
        setItems(previous);
        setMessage({ ok: false, text: "ERROR" });
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">
                <span className="inline-flex items-center gap-1.5">
                  {t.order}
                  <InfoTip text={t.info} />
                </span>
              </th>
              <th className="px-3 py-3">{t.name}</th>
              <th className="px-3 py-3 text-right">{t.products}</th>
              <th className="px-3 py-3">{t.status}</th>
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
              <tbody className="divide-y divide-slate-100">
                {items.map((packName) => (
                  <Row key={packName.id} packName={packName} lang={lang} disabled={saving} />
                ))}
              </tbody>
            </SortableContext>
          </DndContext>
        </table>
      </div>
      {saving ? (
        <p role="status" className="text-sm text-slate-500">{t.saving}</p>
      ) : message ? (
        <p
          role="status"
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"
          }`}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
