"use client";

import { useRef } from "react";

// A photo that opens full size when clicked or tapped. Closes on the X button,
// a tap outside the photo, or Escape.
export function ZoomableImage({
  src,
  labels,
  className,
  imgClassName = "size-full object-cover",
}: {
  src: string;
  labels: { view: string; close: string };
  className?: string;
  imgClassName?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-label={labels.view}
        className={`block cursor-zoom-in ${className ?? ""}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- photos are already compressed, and may come from a local preview */}
        <img src={src} alt="" loading="lazy" className={imgClassName} />
      </button>
      <dialog
        ref={dialog}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        className="m-auto max-h-[92dvh] max-w-[92vw] overflow-visible bg-transparent p-0 backdrop:bg-slate-950/80"
      >
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- same compressed photo shown at full size */}
          <img
            src={src}
            alt=""
            className="max-h-[88dvh] max-w-[92vw] rounded-2xl bg-white object-contain shadow-2xl"
          />
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={labels.close}
            className="absolute -right-2 -top-2 grid size-9 place-items-center rounded-full bg-white text-lg font-bold text-slate-700 shadow-lg"
          >
            ×
          </button>
        </div>
      </dialog>
    </>
  );
}
