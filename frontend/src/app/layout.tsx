import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kriyant — Voice-Programmable Factory Memory",
  description:
    "Hackathon demo for voice-programmable shop-floor monitoring rules, simulated replay, supervisor approval, evidence-backed tickets, and spoken shift handover.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
