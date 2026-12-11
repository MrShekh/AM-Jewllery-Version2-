"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  ClipboardList,
  PlusCircle,
  Scale,
  Users,
  Hammer,
  ShieldCheck,
  Coins,
  Receipt,
  Settings,
  ChevronDown,
  LogOut,
  QrCode,
  X,
  Camera,
  CheckCircle2,
  Flame,
  ShoppingBag,
  BookOpen,
  CalendarClock,
} from "lucide-react";
import jsQR from "jsqr";
import { StagingBanner } from "@/components/StagingBanner";
import {
  clearAllClientCache,
  installMutationCacheInvalidator,
} from "@/lib/client-cache";

export interface AppShellUser {
  userId: string;
  organizationId: string;
  role: "OWNER_ADMIN" | "OPERATOR" | "CUSTOMER" | "CAD_DESIGNER";
  email?: string;
  name?: string;
  customerId?: string | null;
}

export const AppShell: React.FC<{
  actor: AppShellUser;
  children: React.ReactNode;
}> = ({ actor, children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const [currentTab, setCurrentTab] = useState<string>("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setCurrentTab(new URLSearchParams(window.location.search).get("tab") || "");
    }
  }, [pathname]);

  const [scanBanner, setScanBanner] = useState<string | null>(null);
  const [scannerModalOpen, setScannerModalOpen] = useState<boolean>(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const [lanBaseUrl, setLanBaseUrl] = useState<string>("");
  const [manualBagOrQrInput, setManualBagOrQrInput] = useState<string>("");
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedAtRef = useRef<number>(Date.now());
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const handleResolveRef = useRef<(rawValue: string) => Promise<void>>(async () => {});

  useEffect(() => {
    installMutationCacheInvalidator();
    if (actor.role === "CUSTOMER") {
      router.replace("/customer-app");
    } else if (actor.role === "CAD_DESIGNER") {
      router.replace("/cad-dashboard");
    }
  }, [actor.role, router]);

  // Global USB / Bluetooth 2D QR Scanner (keyboard-wedge) listener — works from any screen,
  // even when a weight/text/search input field is currently focused (restores pre-scan input value).
  useEffect(() => {
    let buffer = "";
    let lastKeyTime = 0;
    let burstTarget: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null = null;
    let preBurstValue = "";
    let interceptingInputBurst = false;

    const MODIFIER_KEYS = new Set([
      "Shift",
      "Control",
      "Alt",
      "Meta",
      "CapsLock",
      "NumLock",
      "ScrollLock",
    ]);

    const looksLikeQrPrefix = (buf: string) =>
      buf.length >= 4 &&
      (/^(https?:|http|\/scan|\/stock\/scan|bag-)/i.test(buf) ||
        /\/scan\//i.test(buf) ||
        /\/stock\/scan\//i.test(buf) ||
        /[?&]order=/i.test(buf));

    const isCompleteQrPayload = (buf: string) =>
      buf.length >= 3 &&
      (/\/scan\//i.test(buf) ||
        /\/stock\/scan\//i.test(buf) ||
        /^bag-/i.test(buf) ||
        /[?&]order=/i.test(buf));

    const restoreElementValue = (
      el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null,
      val: string
    ) => {
      if (!el || el.tagName.toLowerCase() === "select") return;
      if (el.value === val) return;
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) {
        setter.call(el, val);
      } else {
        el.value = val;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };

    const resetBurst = () => {
      buffer = "";
      burstTarget = null;
      preBurstValue = "";
      interceptingInputBurst = false;
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (MODIFIER_KEYS.has(e.key)) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const rawTarget = e.target as HTMLElement | null;
      if (rawTarget?.isContentEditable) {
        return;
      }

      const tag = rawTarget?.tagName?.toLowerCase();
      const isFormField =
        tag === "input" || tag === "textarea" || tag === "select";
      const formEl = isFormField
        ? (rawTarget as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)
        : null;

      const now = Date.now();
      const timeoutMs = isFormField ? 85 : 120;
      if (now - lastKeyTime > timeoutMs || (isFormField && formEl !== burstTarget)) {
        buffer = "";
        burstTarget = formEl;
        preBurstValue = formEl && tag !== "select" ? formEl.value : "";
        interceptingInputBurst = false;
      }
      lastKeyTime = now;

      if (e.key === "Enter") {
        const scanned = buffer.trim();
        const savedTarget = burstTarget;
        const savedValue = preBurstValue;
        const matched = isCompleteQrPayload(scanned);
        resetBurst();
        if (matched) {
          e.preventDefault();
          e.stopPropagation();
          if (savedTarget && savedTarget.tagName.toLowerCase() !== "select") {
            restoreElementValue(savedTarget, savedValue);
            savedTarget.blur();
          }
          void handleResolveRef.current(scanned);
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
        if (isFormField) {
          if (!interceptingInputBurst && looksLikeQrPrefix(buffer)) {
            interceptingInputBurst = true;
            e.preventDefault();
            e.stopPropagation();
            if (burstTarget && tag !== "select") {
              restoreElementValue(burstTarget, preBurstValue);
            }
          } else if (interceptingInputBurst) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown, true);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown, true);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const navItems = [
    {
      href: "/dashboard",
      matchPath: "/dashboard",
      label: "Home",
      icon: Home,
    },
    {
      href: "/production-register",
      matchPath: "/production-register",
      label: "Orders",
      icon: ClipboardList,
    },
    {
      href: "/scheduler",
      matchPath: "/scheduler",
      label: "Scheduler",
      icon: CalendarClock,
    },
    {
      href: "/directory?tab=customers",
      matchPath: "/directory",
      matchTab: "customers",
      label: "Customers",
      icon: Users,
    },
    {
      href: "/directory?tab=karigars",
      matchPath: "/directory",
      matchTab: "karigars",
      label: "Karigars",
      icon: Hammer,
    },
    {
      href: "/stock",
      matchPath: "/stock",
      label: "Gold Stock",
      icon: Scale,
    },
    {
      href: "/billing",
      matchPath: "/billing",
      label: "Bills",
      icon: Receipt,
    },
  ];

  const secondaryItems = [
    {
      href: "/app-orders",
      label: "App Orders",
      icon: ShoppingBag,
    },
    {
      href: "/catalogue",
      label: "Design Catalogue",
      icon: BookOpen,
    },
    {
      href: "/casting-loss",
      label: "Casting Loss",
      icon: Flame,
    },
    {
      href: "/loss-checker",
      label: "QR Loss Checker",
      icon: QrCode,
    },
    {
      href: "/orders/new",
      label: "New Order",
      icon: PlusCircle,
    },
    {
      href: "/recovery",
      label: "Recover Karigar Gold",
      icon: Coins,
    },
    {
      href: "/reconciliation",
      label: "Daily Check & Audit",
      icon: ShieldCheck,
    },
    {
      href: "/billing?tab=templates",
      label: "Bill Templates & Settings",
      icon: Settings,
    },
  ];

  // Background Phone-to-Laptop QR Scan Bridge listener (paused when tab is hidden)
  useEffect(() => {
    let active = true;
    let inFlight = false;
    router.prefetch("/production-register");

    const pollQrBridge = async () => {
      if (inFlight || (typeof document !== "undefined" && document.hidden)) return;
      inFlight = true;
      try {
        const res = await fetch("/api/qr-bridge?client=laptop", {
          cache: "no-store",
        });
        if (!res.ok || !active) return;
        const data = await res.json();
        if (data.lanBaseUrl) {
          setLanBaseUrl((prev) =>
            prev === data.lanBaseUrl ? prev : data.lanBaseUrl
          );
        }
        const latest = data.latestScan;
        if (!latest || !latest.scanId) return;

        // If this tab was just opened directly by the QR bridge, mark it as handled
        if (
          typeof window !== "undefined" &&
          window.location.search.includes(`scanned=${encodeURIComponent(latest.scanId)}`)
        ) {
          sessionStorage.setItem("am_v2_last_qr_scan_id", latest.scanId);
          return;
        }

        const lastHandledId = sessionStorage.getItem("am_v2_last_qr_scan_id");
        // Trigger if this scan is new and arrived after (or within 4s of) mount
        if (
          latest.scanId !== lastHandledId &&
          latest.scannedAt >= mountedAtRef.current - 4000
        ) {
          sessionStorage.setItem("am_v2_last_qr_scan_id", latest.scanId);
          setScanBanner(
            `QR Scan Received: Opened Bag #${latest.bagNumber} (${latest.orderName}) for Process Entry`
          );
          setScannerModalOpen(false);
          router.push(
            `/production-register?order=${encodeURIComponent(latest.orderId)}&scanned=${encodeURIComponent(latest.scanId)}`
          );
          setTimeout(() => {
            if (active) setScanBanner(null);
          }, 5000);
        }
      } catch {
        // Ignore network hiccups during polling
      } finally {
        inFlight = false;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document === "undefined" || !document.hidden) {
        void pollQrBridge();
      }
    };

    pollQrBridge();
    const interval = setInterval(pollQrBridge, 6000);
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [router]);

  // Stop webcam when modal closes
  useEffect(() => {
    if (!scannerModalOpen && streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setCameraActive(false);
    }
  }, [scannerModalOpen]);

  // Attach MediaStream after <video> mounts on screen (fixes blank video in Firefox/Chrome)
  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      const video = videoRef.current;
      video.srcObject = streamRef.current;
      void video.play().catch(() => {});
    }
  }, [cameraActive]);

  async function startLaptopCameraScan() {
    setScannerError(null);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      streamRef.current = stream;
      setCameraActive(true);

      // Use native BarcodeDetector if supported by Chrome/Edge on Windows
      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (
              video: HTMLVideoElement
            ) => Promise<Array<{ rawValue: string }>>;
          };
        }
      ).BarcodeDetector;

      if (BarcodeDetectorCtor) {
        const detector = new BarcodeDetectorCtor({ formats: ["qr_code"] });
        const scanLoop = async () => {
          if (!streamRef.current) return;
          if (!videoRef.current) {
            requestAnimationFrame(scanLoop);
            return;
          }
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              await handleResolveQrOrBagInput(codes[0].rawValue);
              return;
            }
          } catch {
            // Continue scanning frames
          }
          if (streamRef.current) {
            requestAnimationFrame(scanLoop);
          }
        };
        requestAnimationFrame(scanLoop);
      } else {
        // Cross-browser fallback (Firefox / Safari) using HD center-ROI + full-frame jsQR (~16 fps)
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        let lastScanAt = 0;
        let frameIdx = 0;
        const scanCanvasLoop = async (ts: number) => {
          if (!streamRef.current || !ctx) return;
          if (!videoRef.current) {
            requestAnimationFrame(scanCanvasLoop);
            return;
          }
          if (ts - lastScanAt >= 60) {
            lastScanAt = ts;
            frameIdx += 1;
            const video = videoRef.current;
            if (video.readyState >= video.HAVE_CURRENT_DATA && video.videoWidth > 0) {
              const vw = video.videoWidth;
              const vh = video.videoHeight;
              // Alternate between crisp center crop (60%) and full frame
              const useCrop = frameIdx % 2 === 0;
              const sx = useCrop ? Math.round(vw * 0.2) : 0;
              const sy = useCrop ? Math.round(vh * 0.2) : 0;
              const sw = useCrop ? Math.round(vw * 0.6) : vw;
              const sh = useCrop ? Math.round(vh * 0.6) : vh;
              const scale = Math.min(1, 640 / sw);
              canvas.width = Math.round(sw * scale);
              canvas.height = Math.round(sh * scale);
              ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: frameIdx % 4 === 0 ? "attemptBoth" : "dontInvert",
              });
              if (code?.data) {
                await handleResolveQrOrBagInput(code.data);
                return;
              }
            }
          }
          if (streamRef.current) {
            requestAnimationFrame(scanCanvasLoop);
          }
        };
        requestAnimationFrame(scanCanvasLoop);
      }
    } catch {
      setScannerError(
        "Could not access laptop camera. You can scan the QR code with your phone camera or enter the Bag Number below."
      );
    }
  }

  async function handleResolveQrOrBagInput(rawValue: string) {
    setScannerError(null);
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    // Extract target from a full URL if scanned from a QR code
    // 1) Stock Box QR: .../stock/scan/<purityCode>
    const stockScanMatch = trimmed.match(/\/stock\/scan\/([^/?#]+)/i);
    if (stockScanMatch?.[1]) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setCameraActive(false);
      }
      setManualBagOrQrInput("");
      setScannerModalOpen(false);
      router.push(
        `/stock/scan/${encodeURIComponent(decodeURIComponent(stockScanMatch[1]))}`
      );
      return;
    }

    // 2) Job Card / Bag QR: .../scan/4360 or ?order=...
    let target = trimmed;
    const scanMatch = trimmed.match(/\/scan\/([^/?#]+)/i);
    const orderParamMatch = trimmed.match(/[?&]order=([^&#]+)/i);
    if (scanMatch?.[1]) {
      target = decodeURIComponent(scanMatch[1]);
    } else if (orderParamMatch?.[1]) {
      target = decodeURIComponent(orderParamMatch[1]);
    }

    const res = await fetch("/api/qr-bridge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target, localOnly: true }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok || !data.event) {
      setScannerError(data.error || "No matching bag/order found.");
      return;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setCameraActive(false);
    }
    setManualBagOrQrInput("");
    setScannerModalOpen(false);
    if (typeof window !== "undefined") {
      sessionStorage.setItem("am_v2_last_qr_scan_id", data.event.scanId);
    }
    setScanBanner(
      `Opened Bag #${data.event.bagNumber} (${data.event.orderName})${
        data.event.sheetTitle ? ` · Folder: ${data.event.sheetTitle}` : ""
      }`
    );
    setTimeout(() => {
      setScanBanner(null);
    }, 4500);
    router.push(
      `/production-register?order=${encodeURIComponent(data.event.orderId)}&scanned=${encodeURIComponent(data.event.scanId)}`
    );
  }

  handleResolveRef.current = handleResolveQrOrBagInput;

  async function handleLogout() {
    clearAllClientCache();
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <StagingBanner />
      <header className="no-print hide-on-print sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1600px] mx-auto px-4 h-12 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link
              href="/production-register"
              className="flex items-center gap-2.5 font-bold text-slate-900 text-sm tracking-tight"
            >
              <img
                src="/am-logo-icon.png"
                alt="AM Jewellery"
                className="w-7 h-8 object-contain shrink-0"
              />
              <span>AM Jewellery ERP</span>
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-xs bg-slate-100 text-slate-700 border border-slate-300">
                v2.0
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                let active = false;
                if (item.matchPath === "/directory") {
                  active =
                    pathname.startsWith("/directory") &&
                    (item.matchTab === "karigars"
                      ? currentTab === "karigars"
                      : currentTab !== "karigars");
                } else if (item.matchPath === "/customers") {
                  active = pathname.startsWith("/customers");
                } else {
                  active =
                    pathname === item.matchPath ||
                    (item.matchPath !== "/" && pathname.startsWith(item.matchPath));
                }
                if (item.matchTab === "customers" && pathname.startsWith("/customers/")) {
                  active = true;
                }
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-bold transition-colors ${
                      active
                        ? "bg-blue-700 text-white shadow-2xs"
                        : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}

              {/* Settings / More secondary menu */}
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs text-xs font-medium transition-colors cursor-pointer ${
                    pathname.startsWith("/recovery") ||
                    pathname.startsWith("/reconciliation") ||
                    pathname.startsWith("/orders/new") ||
                    pathname.startsWith("/loss-checker")
                      ? "bg-blue-50 text-blue-800 border border-blue-200"
                      : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>More</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {moreMenuOpen && (
                  <div className="absolute left-0 mt-1 w-56 bg-white border border-slate-200 rounded-xs shadow-lg py-1 z-50">
                    {secondaryItems.map((sub) => {
                      const SubIcon = sub.icon;
                      return (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          onClick={() => setMoreMenuOpen(false)}
                          className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <SubIcon className="w-3.5 h-3.5 text-slate-500" />
                          <span>{sub.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setScannerError(null);
                setScannerModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xs cursor-pointer shadow-2xs"
              title="Scan Job Card QR Code to open Bag Entry Page"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Scan Bag QR</span>
            </button>

            <div className="text-right hidden sm:block">
              <div className="text-xs font-semibold text-slate-900 leading-none">
                {actor.name || actor.email}
              </div>
              <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                {actor.role} • Asia/Kolkata
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xs hover:bg-slate-100 cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>

        {/* Mobile quick-scroll navigation */}
        <nav className="md:hidden flex items-center gap-1 px-3 py-1.5 border-t border-slate-100 overflow-x-auto bg-slate-50">
          {[...navItems, ...secondaryItems].map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={`mob_${item.href}`}
                href={item.href}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs text-[11px] font-medium whitespace-nowrap bg-white border border-slate-200 text-slate-700 hover:bg-blue-50"
              >
                <Icon className="w-3 h-3" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {scanBanner && (
          <div className="bg-emerald-700 text-white px-4 py-2 text-xs font-bold flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{scanBanner}</span>
          </div>
        )}
      </header>

      {/* QR Scanner Modal (Phone Wi-Fi Bridge + Laptop Camera + USB Scanner) */}
      {scannerModalOpen && (
        <div className="no-print hide-on-print fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-300 rounded-xs max-w-md w-full p-4 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-blue-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  Scan QR (Bag Job Card or Gold Box)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setScannerModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xs space-y-1">
              <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                <span>Option 1: Scan Directly with Your Phone Camera</span>
              </div>
              <p className="text-[11px] text-emerald-800 leading-relaxed">
                Keep your phone on the same Wi-Fi network and scan the QR code printed on the Job Card. This laptop screen will automatically jump to that bag&apos;s entry page!
              </p>
              {lanBaseUrl && (
                <div className="text-[10px] font-mono text-emerald-900 pt-0.5">
                  Laptop Wi-Fi Listener: <strong>{lanBaseUrl}</strong>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-800">
                Option 2: Scan with Laptop Camera
              </div>
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startLaptopCameraScan}
                  className="w-full py-2 px-3 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Open Laptop Camera to Scan QR</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <video
                    ref={videoRef}
                    className="w-full h-48 bg-black rounded-xs object-cover border border-slate-300"
                    autoPlay
                    muted
                    playsInline
                  />
                  <p className="text-[11px] text-center text-slate-600">
                    Hold the printed Job Card QR code in front of your laptop camera...
                  </p>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleResolveQrOrBagInput(manualBagOrQrInput);
              }}
              className="space-y-2 border-t border-slate-200 pt-3"
            >
              <label className="block text-xs font-bold text-slate-800">
                Option 3: USB QR Scanner or Quick Bag Number Jump
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  autoFocus
                  value={manualBagOrQrInput}
                  onChange={(e) => setManualBagOrQrInput(e.target.value)}
                  placeholder="Scan with USB scanner or type Bag # (e.g. 4360)..."
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs font-mono"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xs cursor-pointer"
                >
                  Open Entry
                </button>
              </div>
            </form>

            {scannerError && (
              <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 text-xs rounded-xs">
                {scannerError}
              </div>
            )}
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-4">
        {children}
      </main>
    </div>
  );
};
