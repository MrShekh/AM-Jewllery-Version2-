import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "AM Jewellery — Owner Mobile Dashboard",
  description:
    "Mobile-first workshop manufacturing summary & customer app orders for Owner Admin.",
  manifest: "/owner-manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "AM Owner",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0F3D2E",
  width: "device-width",
  initialScale: 1,
};

export default function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
