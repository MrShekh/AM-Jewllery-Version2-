export interface ShortcutItem {
  keysWin: string[];
  keysMac: string[];
  description: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

export interface GoToShortcutRoute {
  key: string;
  label: string;
  href: string;
  keywords: string;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const plat = (navigator.platform || navigator.userAgent || "").toLowerCase();
  return /mac|iphone|ipad|ipod/.test(plat);
}

export const GO_TO_SHORTCUTS: GoToShortcutRoute[] = [
  { key: "h", label: "Home / Dashboard", href: "/dashboard", keywords: "home dashboard summary stock" },
  { key: "o", label: "Orders Register", href: "/production-register", keywords: "orders register sheet bag filing polish setting" },
  { key: "n", label: "New Order", href: "/orders/new", keywords: "new create bag order" },
  { key: "c", label: "Customers", href: "/directory?tab=customers", keywords: "customers party directory showroom" },
  { key: "k", label: "Karigars", href: "/directory?tab=karigars", keywords: "karigars worker artisan loss" },
  { key: "s", label: "Gold Stock", href: "/stock", keywords: "gold stock fine karat locker" },
  { key: "b", label: "Bills & Receipts", href: "/billing", keywords: "bills invoice receipt payment delivery" },
  { key: "r", label: "Recover Karigar Gold", href: "/recovery", keywords: "recovery recover karigar loss settle" },
  { key: "a", label: "App Orders & Logins", href: "/app-orders", keywords: "app orders cad invites manager login" },
  { key: "d", label: "Scheduler", href: "/scheduler", keywords: "scheduler due date delivery priority" },
];

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Search & Quick Actions (Windows & Mac)",
    items: [
      {
        keysWin: ["Ctrl", "K"],
        keysMac: ["⌘", "K"],
        description: "Open Global Quick Search (jump to any Bag, Customer, Karigar, or Page)",
      },
      {
        keysWin: ["/"],
        keysMac: ["/"],
        description: "Focus search box on the current screen",
      },
      {
        keysWin: ["?"],
        keysMac: ["?"],
        description: "Show or hide this Keyboard Shortcuts guide",
      },
      {
        keysWin: ["Ctrl", "/"],
        keysMac: ["⌘", "/"],
        description: "Show Shortcuts guide (even while typing inside a field)",
      },
      {
        keysWin: ["Esc"],
        keysMac: ["Esc"],
        description: "Close open popup, quick search, or QR scanner",
      },
    ],
  },
  {
    title: "Quick Navigation (Press G, then letter — Same on Windows & Mac)",
    items: GO_TO_SHORTCUTS.map((r) => ({
      keysWin: ["G", r.key.toUpperCase()],
      keysMac: ["G", r.key.toUpperCase()],
      description: `Go to ${r.label}`,
    })),
  },
];
