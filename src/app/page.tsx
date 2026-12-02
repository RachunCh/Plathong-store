import Link from "next/link";
import { Brand } from "@/components/brand";

export default function Home() {
  return (
    <main className="bg-seigaiha flex min-h-screen items-center justify-center px-4 py-8">
      <div className="w-full max-w-md">
        <header className="mb-5 rounded-2xl bg-white/80 p-3 shadow-sm backdrop-blur">
          <Brand subtitle="ระบบจัดการร้านค้า & POS มาตรฐานญี่ปุ่น" />
        </header>

        <section className="overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-slate-200">
          <div className="bg-ink px-6 py-7 text-white">
            <p className="inline-flex items-center gap-2 rounded-full border border-slate-600 bg-ink-soft px-3 py-1 text-xs font-medium text-slate-200">
              <span className="size-2 rounded-full bg-success" />
              ระบบภายในสำหรับพนักงาน (Internal Staff Only)
            </p>
            <h1 className="mt-5 text-2xl font-bold leading-snug">
              ระบบจัดการร้านค้า
            </h1>
            <p className="mt-1 text-sm text-slate-300">店舗管理システム</p>
          </div>

          <div className="space-y-5 px-6 py-7">
            <p className="leading-7 text-slate-600">
              ระบบจัดการภายในสำหรับสินค้า สต็อก การขาย และการเรียกเก็บเงิน
              <br />
              商品・在庫・販売・請求を管理する社内システムです。
            </p>
            <Link
              href="/login"
              className="block w-full rounded-2xl bg-ink px-4 py-3.5 text-center font-bold text-white shadow-md transition hover:bg-ink-soft"
            >
              เข้าสู่ระบบ / ログイン
            </Link>
            <p className="border-t border-slate-200 pt-4 text-xs text-slate-500">
              แอปพลิเคชันกำลังอยู่ระหว่างการพัฒนา · 開発中
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
