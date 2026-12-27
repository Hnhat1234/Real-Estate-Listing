"use client";

import { useEffect, useId, useRef, useState } from "react";

interface Lens {
  width: number;
  height: number;
  map: string;
}

// Draw a half-resolution displacement map. Red and green encode how far to
// sample toward the centre in each direction, fading to neutral inside the rim.
function drawLens(width: number, height: number, radius: number): Lens | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width / 2);
  canvas.height = Math.ceil(height / 2);
  const context = canvas.getContext("2d");
  if (!context) return null;

  const image = context.createImageData(canvas.width, canvas.height);
  const rim = Math.min(20, width / 2, height / 2);
  for (let row = 0; row < canvas.height; row++) {
    const y = ((row + 0.5) / canvas.height - 0.5) * height;
    for (let column = 0; column < canvas.width; column++) {
      const x = ((column + 0.5) / canvas.width - 0.5) * width;
      const dx = Math.abs(x) - width / 2 + radius;
      const dy = Math.abs(y) - height / 2 + radius;
      const cornerX = Math.max(dx, 0);
      const cornerY = Math.max(dy, 0);
      const distance = Math.hypot(cornerX, cornerY);
      const depth = radius - distance - Math.min(Math.max(dx, dy), 0);
      const bend = 127 * Math.max(0, 1 - Math.max(0, depth) / rim) ** 2;
      const normalX = distance ? cornerX / distance : Number(dx > dy);
      const normalY = distance ? cornerY / distance : Number(dx <= dy);
      const index = (row * canvas.width + column) * 4;
      image.data[index] = 128 - Math.sign(x) * normalX * bend;
      image.data[index + 1] = 128 - Math.sign(y) * normalY * bend;
      image.data[index + 2] = 128;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return { width, height, map: canvas.toDataURL() };
}

// Mount inside a positioned, isolated surface. Only the backdrop is refracted.
export function LiquidGlass() {
  const filterId = "lens-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const layer = useRef<HTMLDivElement>(null);
  const [lens, setLens] = useState<Lens | null>(null);

  useEffect(() => {
    const element = layer.current;
    // Browsers without SVG backdrop filters use the CSS blur.
    if (!element || !/Chrom(e|ium)\//.test(navigator.userAgent)) return;
    let timer: number;
    const redraw = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const { offsetWidth: width, offsetHeight: height } = element;
        if (!width || !height) return;
        const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius);
        setLens(drawLens(width, height, Math.min(radius, width / 2, height / 2)));
      }, 60);
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(element);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      ref={layer}
      className="liquid-glass"
      style={lens ? { backdropFilter: `blur(8px) saturate(1.3) url(#${filterId})` } : undefined}
    >
      {lens && (
        <svg className="absolute size-0" colorInterpolationFilters="sRGB">
          <filter id={filterId} x="0" y="0" width={lens.width} height={lens.height} filterUnits="userSpaceOnUse">
            <feImage href={lens.map} width={lens.width} height={lens.height} preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale="64" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
    </div>
  );
}
