"use client";

import { useEffect, useId, useState } from "react";
import { buttonClasses } from "@/components/pill-button";
import { ZoomableImage } from "@/components/zoomable-image";

const MAX_SIDE = 800;

// Shrinks a photo in the browser (phone photos are often 5 MB or more) and
// converts it to WebP, falling back to JPEG.
async function compress(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  for (const type of ["image/webp", "image/jpeg"]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, 0.82),
    );
    if (blob && blob.type === type) {
      return new File([blob], `photo.${type === "image/webp" ? "webp" : "jpg"}`, { type });
    }
  }
  throw new Error("compress failed");
}

// A photo is chosen here but only sent when the surrounding form is submitted
// (the parent adds `file` to the form data). `removed` asks the server to drop
// the existing photo.
export function ImagePicker({
  currentUrl,
  file,
  removed,
  onFileChange,
  onRemovedChange,
  error,
  labels,
}: {
  currentUrl: string | null;
  file: File | null;
  removed: boolean;
  onFileChange: (file: File | null) => void;
  onRemovedChange: (removed: boolean) => void;
  error?: string;
  labels: {
    choose: string;
    change: string;
    remove: string;
    undo: string;
    empty: string;
    failed: string;
    view: string;
    close: string;
  };
}) {
  const inputId = useId();
  const [preview, setPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState("");

  // Release the browser's preview memory when it is replaced or removed.
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    setLocalError("");
    try {
      const compressed = await compress(chosen);
      onFileChange(compressed);
      onRemovedChange(false);
      setPreview(URL.createObjectURL(compressed));
    } catch {
      setLocalError(labels.failed);
    }
  }

  function clearNew() {
    onFileChange(null);
    setPreview(null);
  }

  const shown = preview ?? (removed ? null : currentUrl);
  const message = localError || error;

  return (
    <div>
      <div className="grid aspect-square w-40 place-items-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-slate-50">
        {shown ? (
          <ZoomableImage
            src={shown}
            labels={{ view: labels.view, close: labels.close }}
            className="size-full"
          />
        ) : (
          <span className="px-3 text-center text-xs text-slate-400">{labels.empty}</span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className={`${buttonClasses("primary")} cursor-pointer`}>
          {shown ? labels.change : labels.choose}
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/*"
          onChange={pick}
          className="sr-only"
        />
        {file ? (
          <button type="button" onClick={clearNew} className={buttonClasses("danger")}>
            {labels.remove}
          </button>
        ) : currentUrl && !removed ? (
          <button type="button" onClick={() => onRemovedChange(true)} className={buttonClasses("danger")}>
            {labels.remove}
          </button>
        ) : removed ? (
          <button type="button" onClick={() => onRemovedChange(false)} className={buttonClasses("primary")}>
            {labels.undo}
          </button>
        ) : null}
      </div>
      {message ? <p className="mt-1 text-xs text-red-600">{message}</p> : null}
    </div>
  );
}
