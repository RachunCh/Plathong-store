import { Suspense } from "react";
import { AppFrame } from "./app-frame";

// The frame reads the session, so it renders at request time behind Suspense.
function FrameFallback() {
  return (
    <div className="min-h-screen bg-surface md:flex">
      <aside className="hidden w-64 shrink-0 bg-ink md:block" />
      <div className="flex-1">
        <div className="h-16 border-b border-slate-200 bg-white" />
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<FrameFallback />}>
      <AppFrame>{children}</AppFrame>
    </Suspense>
  );
}
