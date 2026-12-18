"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Search,
  Keyboard,
  HelpCircle,
  Smartphone,
} from "lucide-react";
import jsQR from "jsqr";
import { StagingBanner } from "@/components/StagingBanner";
import { HelpGuideModal } from "@/components/HelpGuideModal";
import {
  clearAllClientCache,
  fetchCachedJson,
  installMutationCacheInvalidator,
} from "@/lib/client-cache";
import { smartFilterAndRank } from "@/lib/smart-search";
import {
  GO_TO_SHORTCUTS,
  SHORTCUT_GROUPS,
  isMacPlatform,
} from "@/lib/keyboard-shortcuts";
import {
  AUTO_DECIMAL_STORAGE_KEY,
  allowsNegativeWeight,
  applyAutoDecimalKey,
  formatWeightUnitHint,
  isAutoDecimalWeightInput,
  parsePastedWeight,
  setReactControlledInputValue,
} from "@/lib/auto-decimal-weight";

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
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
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
  const lastScannerKeyAtRef = useRef<number>(0);

  // Global Quick Search (Ctrl+K / Cmd+K) & Keyboard Shortcuts
  const [isMac, setIsMac] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickHighlight, setQuickHighlight] = useState(0);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickOrders, setQuickOrders] = useState<
    Array<{
      id: string;
      bagNumber: string;
      orderName: string;
      customerName: string;
      purityLabel: string;
      status: string;
    }>
  >([]);
  const [quickCustomers, setQuickCustomers] = useState<
    Array<{ id: string; name: string; customerCode: string; phone?: string | null }>
  >([]);
  const [quickKarigars, setQuickKarigars] = useState<
    Array<{ id: string; name: string; karigarCode: string; phone?: string | null }>
  >([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [autoDecimalEnabled, setAutoDecimalEnabled] = useState(true);
  const [weightHint, setWeightHint] = useState<{
    text: string;
    top: number;
    left: number;
    hasValue: boolean;
  } | null>(null);
  const [goChordActive, setGoChordActive] = useState(false);
  const quickSearchInputRef = useRef<HTMLInputElement | null>(null);
  const goChordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const goChordActiveRef = useRef(false);

  useEffect(() => {
    setIsMac(isMacPlatform());
    try {
      const saved = window.localStorage.getItem(AUTO_DECIMAL_STORAGE_KEY);
      if (saved === "0") {
        setAutoDecimalEnabled(false);
      }
    } catch {
      // ignore localStorage access failures
    }

    let active = true;
    const syncFromOrg = async () => {
      try {
        const res = await fetch("/api/org-preferences", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          autoDecimalWeightEnabled?: boolean;
        };
        if (
          active &&
          data.ok &&
          typeof data.autoDecimalWeightEnabled === "boolean"
        ) {
          setAutoDecimalEnabled(data.autoDecimalWeightEnabled);
          try {
            window.localStorage.setItem(
              AUTO_DECIMAL_STORAGE_KEY,
              data.autoDecimalWeightEnabled ? "1" : "0"
            );
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore network hiccups
      }
    };

    void syncFromOrg();

    const handleStorage = (e: StorageEvent) => {
      if (e.key === AUTO_DECIMAL_STORAGE_KEY && e.newValue !== null) {
        setAutoDecimalEnabled(e.newValue !== "0");
      }
    };
    const handleFocusOrVis = () => {
      if (document.visibilityState === "hidden") return;
      void syncFromOrg();
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", handleFocusOrVis);
    document.addEventListener("visibilitychange", handleFocusOrVis);
    return () => {
      active = false;
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", handleFocusOrVis);
      document.removeEventListener("visibilitychange", handleFocusOrVis);
    };
  }, []);

  const toggleAutoDecimalMode = () => {
    const next = !autoDecimalEnabled;
    setAutoDecimalEnabled(next);
    try {
      window.localStorage.setItem(AUTO_DECIMAL_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
    if (actor.role === "OWNER_ADMIN" || actor.role === "OPERATOR") {
      void fetch("/api/org-preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoDecimalWeightEnabled: next }),
      }).catch(() => {});
    }
  };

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
      if (now - lastKeyTime <= 140) {
        lastScannerKeyAtRef.current = now;
      }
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
          if (pathnameRef.current === "/loss-checker") {
            if (savedTarget && savedTarget.tagName.toLowerCase() !== "select") {
              restoreElementValue(savedTarget, savedValue);
            }
            window.dispatchEvent(
              new CustomEvent("am-erp:loss-checker-scan", {
                detail: { query: scanned },
              })
            );
            return;
          }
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

  // Unified Windows (Ctrl) & Mac (Cmd) + Go-To Keyboard Shortcuts
  useEffect(() => {
    const clearGoChord = () => {
      goChordActiveRef.current = false;
      setGoChordActive(false);
      if (goChordTimerRef.current) {
        clearTimeout(goChordTimerRef.current);
        goChordTimerRef.current = null;
      }
    };

    const handleShortcutKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const lowerKey = e.key.toLowerCase();

      // Ctrl+K / Cmd+K -> Toggle Global Quick Search (works anywhere, even inside inputs)
      if (mod && !e.altKey && lowerKey === "k") {
        e.preventDefault();
        clearGoChord();
        setShortcutsOpen(false);
        setHelpOpen(false);
        setQuickSearchOpen((v) => !v);
        return;
      }

      // Ctrl+/ or Cmd+/ -> Toggle Shortcuts Help modal
      if (mod && !e.altKey && e.key === "/") {
        e.preventDefault();
        clearGoChord();
        setQuickSearchOpen(false);
        setHelpOpen(false);
        setShortcutsOpen((v) => !v);
        return;
      }

      if (e.key === "Escape") {
        clearGoChord();
        if (quickSearchOpen || shortcutsOpen || scannerModalOpen || helpOpen) {
          setQuickSearchOpen(false);
          setShortcutsOpen(false);
          setScannerModalOpen(false);
          setHelpOpen(false);
        }
        return;
      }

      // Never trigger single-key shortcuts while typing inside an input or during a USB QR burst
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable ||
        mod ||
        e.altKey
      ) {
        return;
      }
      if (Date.now() - lastScannerKeyAtRef.current < 220) {
        return;
      }

      if (goChordActiveRef.current) {
        const route = GO_TO_SHORTCUTS.find((r) => r.key === lowerKey);
        clearGoChord();
        if (route) {
          e.preventDefault();
          router.push(route.href);
        }
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        setQuickSearchOpen(false);
        setShortcutsOpen((v) => !v);
        return;
      }

      if (e.key === "/") {
        const searchInput =
          (document.querySelector(
            'input[data-page-search="true"]:not([disabled])'
          ) as HTMLInputElement | null) ||
          (document.querySelector(
            'input[type="search"]:not([disabled])'
          ) as HTMLInputElement | null);
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
        return;
      }

      if (lowerKey === "g" && !e.shiftKey) {
        goChordActiveRef.current = true;
        setGoChordActive(true);
        if (goChordTimerRef.current) clearTimeout(goChordTimerRef.current);
        goChordTimerRef.current = setTimeout(() => {
          goChordActiveRef.current = false;
          setGoChordActive(false);
        }, 1100);
      }
    };

    window.addEventListener("keydown", handleShortcutKeyDown);
    return () => {
      clearGoChord();
      window.removeEventListener("keydown", handleShortcutKeyDown);
    };
  }, [router, quickSearchOpen, shortcutsOpen, scannerModalOpen, helpOpen]);

  // Global ATM-style 3-decimal no-dot weight entry for all gram inputs (step="0.001" | "0.0001")
  useEffect(() => {
    if (!autoDecimalEnabled) {
      setWeightHint(null);
      return;
    }
    const replaceOnFirstDigitMap = new WeakMap<HTMLInputElement, boolean>();
    const pendingNegativeMap = new WeakMap<HTMLInputElement, boolean>();
    let activeInput: HTMLInputElement | null = null;

    const syncHint = (el: HTMLInputElement | null) => {
      if (!el || !document.contains(el)) {
        setWeightHint(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      const showAbove = rect.bottom + 34 > vh && rect.top > 36;
      const top = showAbove ? rect.top - 28 : rect.bottom + 4;
      const left = Math.min(Math.max(8, rect.left), Math.max(8, vw - 270));
      const isPendingNeg = pendingNegativeMap.get(el) ?? false;
      setWeightHint({
        text: formatWeightUnitHint(el.value, isPendingNeg),
        top,
        left,
        hasValue: el.value.trim() !== "" || isPendingNeg,
      });
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isAutoDecimalWeightInput(e.target)) return;
      activeInput = e.target;
      replaceOnFirstDigitMap.set(e.target, e.target.value.trim() !== "");
      pendingNegativeMap.delete(e.target);
      syncHint(e.target);
    };

    const handleFocusOut = (e: FocusEvent) => {
      if (e.target instanceof HTMLInputElement) {
        replaceOnFirstDigitMap.delete(e.target);
        pendingNegativeMap.delete(e.target);
        if (activeInput === e.target) {
          activeInput = null;
          setWeightHint(null);
        }
      }
    };

    const runKey = (el: HTMLInputElement, key: string, ev: Event) => {
      const res = applyAutoDecimalKey(
        {
          value: el.value,
          replaceOnFirstDigit: replaceOnFirstDigitMap.get(el) ?? false,
          allowNegative: allowsNegativeWeight(el),
          pendingNegative: pendingNegativeMap.get(el) ?? false,
        },
        key
      );
      if (!res.handled) return;
      ev.preventDefault();
      replaceOnFirstDigitMap.set(el, res.nextReplaceOnFirstDigit);
      pendingNegativeMap.set(el, res.nextPendingNegative);
      if (res.nextValue !== el.value) {
        setReactControlledInputValue(el, res.nextValue);
      }
      activeInput = el;
      syncHint(el);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!isAutoDecimalWeightInput(e.target)) return;
      const mappedKey =
        e.code === "NumpadSubtract" || e.key === "Subtract"
          ? "-"
          : e.code === "NumpadAdd" || e.key === "Add"
          ? "+"
          : e.key;
      runKey(e.target, mappedKey, e);
    };

    const handleBeforeInput = (e: InputEvent) => {
      if (e.defaultPrevented || !isAutoDecimalWeightInput(e.target)) return;
      let mappedKey: string | null = null;
      if (e.inputType === "insertText" && e.data && e.data.length === 1) {
        mappedKey = e.data;
      } else if (e.inputType === "deleteContentBackward") {
        mappedKey = "Backspace";
      } else if (e.inputType === "deleteContentForward") {
        mappedKey = "Delete";
      }
      if (!mappedKey) return;
      runKey(e.target, mappedKey, e);
    };

    const handlePaste = (e: ClipboardEvent) => {
      if (!isAutoDecimalWeightInput(e.target)) return;
      const text = e.clipboardData?.getData("text") ?? "";
      const parsed = parsePastedWeight(text, allowsNegativeWeight(e.target));
      if (parsed === null) return;
      e.preventDefault();
      replaceOnFirstDigitMap.set(e.target, false);
      pendingNegativeMap.delete(e.target);
      setReactControlledInputValue(e.target, parsed);
      activeInput = e.target;
      syncHint(e.target);
    };

    const handleInput = (e: Event) => {
      if (!isAutoDecimalWeightInput(e.target)) return;
      if (activeInput === e.target) {
        syncHint(e.target);
      }
    };

    const handleScrollOrResize = () => {
      if (activeInput) syncHint(activeInput);
    };

    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("beforeinput", handleBeforeInput);
    document.addEventListener("paste", handlePaste);
    document.addEventListener("input", handleInput);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      setWeightHint(null);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("beforeinput", handleBeforeInput);
      document.removeEventListener("paste", handlePaste);
      document.removeEventListener("input", handleInput);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [autoDecimalEnabled]);

  // Lazy-load data for Global Quick Search only when opened
  useEffect(() => {
    if (!quickSearchOpen) return;
    setQuickHighlight(0);
    const t = setTimeout(() => quickSearchInputRef.current?.focus(), 15);
    let active = true;
    setQuickLoading(true);
    Promise.all([
      fetchCachedJson<{
        ok?: boolean;
        rows?: Array<{
          order: { id: string; bagNumber: string; orderName: string; status: string };
          customer: { name: string };
          purity: { displayLabel: string };
        }>;
      }>("/api/orders?lite=1", { ttlMs: 60_000 }).catch(() => null),
      fetchCachedJson<{
        ok?: boolean;
        customers?: Array<{ id: string; name: string; customerCode: string; phone?: string | null }>;
      }>("/api/customers", { ttlMs: 60_000 }).catch(() => null),
      fetchCachedJson<{
        ok?: boolean;
        karigars?: Array<{ id: string; name: string; karigarCode: string; phone?: string | null }>;
      }>("/api/karigars", { ttlMs: 60_000 }).catch(() => null),
    ])
      .then(([ord, cust, kar]) => {
        if (!active) return;
        if (ord?.ok && ord.rows) {
          setQuickOrders(
            ord.rows.map((r) => ({
              id: r.order.id,
              bagNumber: r.order.bagNumber,
              orderName: r.order.orderName,
              customerName: r.customer.name,
              purityLabel: r.purity.displayLabel,
              status: r.order.status,
            }))
          );
        }
        if (cust?.ok && cust.customers) {
          setQuickCustomers(cust.customers);
        }
        if (kar?.ok && kar.karigars) {
          setQuickKarigars(kar.karigars);
        }
      })
      .finally(() => {
        if (active) setQuickLoading(false);
      });

    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [quickSearchOpen]);

  const quickResults = useMemo(() => {
    const q = quickQuery.trim();
    type QuickItem = {
      id: string;
      kind: "PAGE" | "BAG" | "CUSTOMER" | "KARIGAR";
      title: string;
      subtitle: string;
      href: string;
    };

    const pageItems: QuickItem[] = GO_TO_SHORTCUTS.map((r) => ({
      id: `page_${r.href}`,
      kind: "PAGE",
      title: r.label,
      subtitle: `Shortcut: G then ${r.key.toUpperCase()}`,
      href: r.href,
    }));

    if (!q) {
      return pageItems;
    }

    const matchedPages = smartFilterAndRank(GO_TO_SHORTCUTS, q, (r) => [
      { text: r.label, weight: 1.2 },
      { text: r.keywords, weight: 0.9 },
    ])
      .slice(0, 3)
      .map<QuickItem>((r) => ({
        id: `page_${r.href}`,
        kind: "PAGE",
        title: r.label,
        subtitle: `Page · G then ${r.key.toUpperCase()}`,
        href: r.href,
      }));

    const matchedCustomers = smartFilterAndRank(quickCustomers, q, (c) => [
      { text: c.name, weight: 1.4 },
      { text: c.customerCode, weight: 1.2 },
      { text: c.phone || "", weight: 1.0 },
    ])
      .slice(0, 6)
      .map<QuickItem>((c) => ({
        id: `cust_${c.id}`,
        kind: "CUSTOMER",
        title: c.name,
        subtitle: `Customer · ${c.customerCode}${c.phone ? ` · ${c.phone}` : ""}`,
        href: `/customers/${c.id}`,
      }));

    const matchedKarigars = smartFilterAndRank(quickKarigars, q, (k) => [
      { text: k.name, weight: 1.4 },
      { text: k.karigarCode, weight: 1.2 },
      { text: k.phone || "", weight: 1.0 },
    ])
      .slice(0, 4)
      .map<QuickItem>((k) => ({
        id: `kar_${k.id}`,
        kind: "KARIGAR",
        title: k.name,
        subtitle: `Karigar · ${k.karigarCode}`,
        href: `/karigars/${k.id}`,
      }));

    const matchedOrders = smartFilterAndRank(quickOrders, q, (o) => [
      { text: o.bagNumber, weight: 1.5 },
      { text: o.customerName, weight: 1.3 },
      { text: o.orderName, weight: 1.2 },
      { text: o.purityLabel, weight: 0.9 },
    ])
      .slice(0, 8)
      .map<QuickItem>((o) => ({
        id: `ord_${o.id}`,
        kind: "BAG",
        title: `Bag #${o.bagNumber} — ${o.orderName}`,
        subtitle: `${o.customerName} · ${o.purityLabel} · ${o.status}`,
        href: `/production-register?order=${encodeURIComponent(o.id)}`,
      }));

    // Rank Bag matches first if query looks numeric/bag#, otherwise Customers + Bags + Karigars + Pages
    const isBagLike = /^#?\d+$|^bag\s*#?\d+/i.test(q);
    return isBagLike
      ? [...matchedOrders, ...matchedCustomers, ...matchedKarigars, ...matchedPages]
      : [...matchedCustomers, ...matchedOrders, ...matchedKarigars, ...matchedPages];
  }, [quickQuery, quickOrders, quickCustomers, quickKarigars]);

  useEffect(() => {
    setQuickHighlight(0);
  }, [quickQuery]);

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
    ...(actor.role === "OWNER_ADMIN"
      ? [
          {
            href: "/owner",
            label: "Owner Phone Dashboard",
            icon: Smartphone,
          },
          {
            href: "/ai-assistant",
            label: "AI Assistant (Staging)",
            icon: Smartphone,
          },
        ]
      : []),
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
          setScannerModalOpen(false);
          if (pathnameRef.current === "/loss-checker") {
            setScanBanner(
              `Added Bag #${latest.bagNumber} (${latest.orderName}) to QR Loss Checker`
            );
            window.dispatchEvent(
              new CustomEvent("am-erp:loss-checker-scan", {
                detail: { query: latest.bagNumber || latest.orderId },
              })
            );
            setTimeout(() => {
              if (active) setScanBanner(null);
            }, 4000);
            return;
          }
          setScanBanner(
            `QR Scan Received: Opened Bag #${latest.bagNumber} (${latest.orderName}) for Process Entry`
          );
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

    if (pathnameRef.current === "/loss-checker") {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setCameraActive(false);
      }
      setManualBagOrQrInput("");
      setScannerModalOpen(false);
      window.dispatchEvent(
        new CustomEvent("am-erp:loss-checker-scan", {
          detail: { query: target },
        })
      );
      return;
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
                  <div className="absolute left-0 mt-1 w-64 bg-white border border-slate-200 rounded-xs shadow-lg py-1 z-50">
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
                    <div className="border-t border-slate-200 mt-1 pt-1 px-2 pb-1">
                      <button
                        type="button"
                        onClick={toggleAutoDecimalMode}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xs text-xs font-semibold cursor-pointer transition-colors ${
                          autoDecimalEnabled
                            ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-950 border border-emerald-200"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                        title={
                          autoDecimalEnabled
                            ? "Universal No-Dot Weight Mode (ON for all pages & devices): 5 -> 5 mg, 500 -> 500 mg, 5000 -> 5 g. Click to switch OFF everywhere."
                            : "Universal No-Dot Weight Mode (OFF everywhere): Normal dot entry. Click to turn ON for all pages & devices."
                        }
                      >
                        <span className="text-left">
                          <span className="block font-bold">Auto Weight (0.000)</span>
                          <span className="block text-[10px] font-normal text-slate-500">
                            Universal (all pages &amp; devices)
                          </span>
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold ${
                            autoDecimalEnabled
                              ? "bg-emerald-700 text-white"
                              : "bg-slate-500 text-white"
                          }`}
                        >
                          {autoDecimalEnabled ? "ON" : "OFF"}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setQuickQuery("");
                setQuickSearchOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200/80 border border-slate-300 rounded-xs cursor-pointer"
              title={`Quick Search (${isMac ? "⌘K" : "Ctrl+K"})`}
            >
              <Search className="w-3.5 h-3.5 text-slate-500" />
              <span>Quick Find</span>
              <kbd className="px-1.5 py-0.2 bg-white border border-slate-300 rounded-xs text-[10px] font-mono text-slate-600">
                {isMac ? "⌘K" : "Ctrl+K"}
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="hidden sm:inline-flex items-center justify-center p-1.5 text-slate-600 bg-white hover:bg-slate-100 border border-slate-300 rounded-xs cursor-pointer"
              title="Keyboard Shortcuts (?)"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-300 rounded-xs cursor-pointer"
              title="Step-by-Step Software Guide (English / Hinglish)"
            >
              <HelpCircle className="w-3.5 h-3.5 text-blue-700" />
              <span>Help</span>
            </button>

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
          <button
            type="button"
            onClick={toggleAutoDecimalMode}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xs text-[11px] font-bold whitespace-nowrap border cursor-pointer ${
              autoDecimalEnabled
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-white border-slate-300 text-slate-600"
            }`}
          >
            <span>Auto 0.000: {autoDecimalEnabled ? "ON" : "OFF"}</span>
          </button>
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

      {/* Global Quick Search Palette (Ctrl+K / Cmd+K) */}
      {quickSearchOpen && (
        <div
          onClick={() => setQuickSearchOpen(false)}
          className="no-print hide-on-print fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center pt-16 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-300 rounded-md max-w-xl w-full shadow-2xl overflow-hidden"
          >
            <div className="p-3 border-b border-slate-200 flex items-center gap-2 bg-slate-50">
              <Search className="w-4 h-4 text-slate-500 shrink-0" />
              <input
                ref={quickSearchInputRef}
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setQuickHighlight((i) =>
                      quickResults.length ? (i + 1) % quickResults.length : 0
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setQuickHighlight((i) =>
                      quickResults.length
                        ? (i - 1 + quickResults.length) % quickResults.length
                        : 0
                    );
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    const chosen = quickResults[quickHighlight] || quickResults[0];
                    if (chosen) {
                      setQuickSearchOpen(false);
                      setQuickQuery("");
                      router.push(chosen.href);
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setQuickSearchOpen(false);
                  }
                }}
                placeholder="Search any Bag #, Customer (e.g. suvam), Karigar, or Page..."
                className="flex-1 text-sm bg-transparent focus:outline-none text-slate-900"
              />
              {quickLoading && (
                <span className="text-[11px] text-slate-400">Loading...</span>
              )}
              <button
                type="button"
                onClick={() => setQuickSearchOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {quickResults.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No matching Bag, Customer, Karigar, or Page for &ldquo;{quickQuery}&rdquo;
                </div>
              ) : (
                quickResults.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setQuickHighlight(idx)}
                    onClick={() => {
                      setQuickSearchOpen(false);
                      setQuickQuery("");
                      router.push(item.href);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer ${
                      idx === quickHighlight ? "bg-amber-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-xs text-[10px] font-bold shrink-0 ${
                        item.kind === "BAG"
                          ? "bg-blue-100 text-blue-800"
                          : item.kind === "CUSTOMER"
                          ? "bg-emerald-100 text-emerald-800"
                          : item.kind === "KARIGAR"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {item.kind}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
              <span>Smart phonetic search: &ldquo;suvam&rdquo; finds &ldquo;Subham&rdquo;, &ldquo;247&rdquo; finds Bag #247</span>
              <span>↑↓ Move · Enter Open · Esc Close</span>
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Help Modal (? or Ctrl+/ or Cmd+/) */}
      {shortcutsOpen && (
        <div
          onClick={() => setShortcutsOpen(false)}
          className="no-print hide-on-print fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-300 rounded-md max-w-lg w-full p-4 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-slate-800" />
                <h2 className="text-sm font-bold text-slate-900">
                  Keyboard Shortcuts ({isMac ? "Mac" : "Windows"} Mode)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[11px] text-slate-600">
              All letter keys work identically on Windows and Mac. Use <strong>Ctrl</strong> on Windows and <strong>⌘ Command</strong> on Mac.
            </p>

            {SHORTCUT_GROUPS.map((grp) => (
              <div key={grp.title} className="space-y-2">
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {grp.title}
                </h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xs">
                  {grp.items.map((item) => {
                    const keys = isMac ? item.keysMac : item.keysWin;
                    return (
                      <div
                        key={item.description}
                        className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="text-slate-700">{item.description}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {keys.map((k, kIdx) => (
                            <React.Fragment key={`${item.description}-${kIdx}`}>
                              {kIdx > 0 && (
                                <span className="text-[10px] text-slate-400">
                                  {grp.title.includes("Press G") ? "then" : "+"}
                                </span>
                              )}
                              <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-300 rounded-xs font-mono text-[11px] font-semibold text-slate-800">
                                {k}
                              </kbd>
                            </React.Fragment>
                          ))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step-by-Step Software Help Modal */}
      <HelpGuideModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      {/* Live Floating Weight Unit Indicator Pill (mg / g) */}
      {weightHint && (
        <div
          style={{ top: weightHint.top, left: weightHint.left }}
          className={`no-print hide-on-print fixed z-[70] pointer-events-none px-2 py-0.5 rounded-xs shadow-md border text-[11px] font-mono font-bold whitespace-nowrap ${
            weightHint.hasValue
              ? "bg-emerald-900 text-emerald-50 border-emerald-500"
              : "bg-slate-800 text-slate-100 border-slate-600"
          }`}
        >
          {weightHint.text}
        </div>
      )}

      {/* Go-To Chord Helper Toast */}
      {goChordActive && (
        <div className="no-print hide-on-print fixed bottom-4 right-4 z-50 bg-slate-900 text-white px-3.5 py-2.5 rounded-md shadow-xl text-[11px] space-y-1 max-w-sm border border-amber-500/40">
          <div className="font-bold text-amber-300">
            Go To Page (press next key):
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono">
            <span><strong>H</strong> Home</span>
            <span><strong>O</strong> Orders</span>
            <span><strong>N</strong> New Order</span>
            <span><strong>C</strong> Customers</span>
            <span><strong>K</strong> Karigars</span>
            <span><strong>S</strong> Gold Stock</span>
            <span><strong>B</strong> Bills</span>
            <span><strong>R</strong> Recovery</span>
            <span><strong>A</strong> App Orders</span>
            <span><strong>D</strong> Scheduler</span>
          </div>
        </div>
      )}
    </div>
  );
};
