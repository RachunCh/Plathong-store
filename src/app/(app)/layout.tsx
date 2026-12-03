import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { AppFrame } from "./app-frame";

// The frame reads the session, so it renders at request time behind Suspense.
function FrameFallback() {
  return (
    <div className="min-h-screen bg-surface">
      <header className="bg-ink px-4 py-3">
        <div className="mx-auto max-w-7xl">
          <Brand variant="dark" subtitle="Retail & POS" />
        </div>
      </header>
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
