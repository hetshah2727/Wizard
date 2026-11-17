"use client";

import { useEffect, useState } from "react";
import { ImageOff } from "./icons";

/** <img> that degrades to a designed placeholder when the file is missing. */
export default function ReportImage({
  src,
  alt,
  className = "",
  compact = false,
}: {
  src: string;
  alt: string;
  className?: string;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (failed)
    return (
      <div className={`grid place-items-center bg-subtle text-faint ${className}`} data-testid="image-unavailable">
        <div className="text-center">
          <ImageOff size={compact ? 16 : 22} className="mx-auto" />
          <p className={compact ? "sr-only" : "mt-1.5 text-xs"}>Image unavailable</p>
        </div>
      </div>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} loading="lazy" onError={() => setFailed(true)} />;
}
