"use client";

import { useEffect, useRef, useState } from "react";
import { ImageOff } from "./icons";

/** <img> that shimmers while loading, fades in once decoded, and degrades to a placeholder if missing. */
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
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setFailed(false);
    // a cached image may have finished before hydration attached onLoad
    setLoaded(!!ref.current?.complete && ref.current.naturalWidth > 0);
  }, [src]);
  if (failed)
    return (
      <div className={`fade-up grid place-items-center bg-subtle text-faint ${className}`} data-testid="image-unavailable">
        <div className="text-center">
          <ImageOff size={compact ? 16 : 22} className="mx-auto" />
          <p className={compact ? "sr-only" : "mt-1.5 text-xs"}>Image unavailable</p>
        </div>
      </div>
    );
  return (
    <span className={`relative block overflow-hidden ${loaded ? "" : "skeleton"} ${className}`} style={{ padding: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={ref}
        src={src}
        alt={alt}
        className="img-fade block h-full w-full"
        style={{ objectFit: "inherit", objectPosition: "inherit" }}
        data-loaded={loaded ? "1" : "0"}
        loading="lazy"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </span>
  );
}
