import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dellivery NDR Rescue",
  description: "AI agent that rescues failed cash-on-delivery shipments over chat, in the customer's language.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#008069" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
