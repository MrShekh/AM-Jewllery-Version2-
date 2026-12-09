"use client";

import { useEffect } from "react";

/**
 * Globally prevents accidental value changes when scrolling the mouse wheel
 * over any focused <input type="number"> across the entire application.
 * Blurring in the capture phase stops the browser from stepping the number
 * while allowing normal page scrolling to continue smoothly.
 */
export function DisableNumberWheel() {
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement &&
        target.type === "number" &&
        document.activeElement === target
      ) {
        target.blur();
      }
    };

    document.addEventListener("wheel", handleWheel, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener("wheel", handleWheel, { capture: true });
    };
  }, []);

  return null;
}
