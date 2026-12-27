import type { Metadata } from "next";
import "./globals.css";
import { SessionGate } from "@/components/Session";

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
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400;600;700&family=Noto+Sans+Arabic:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&family=Noto+Sans+Gujarati:wght@400;600;700&family=Noto+Sans+Gurmukhi:wght@400;600;700&family=Noto+Sans+Kannada:wght@400;600;700&family=Noto+Sans+Malayalam:wght@400;600;700&family=Noto+Sans+Ol+Chiki:wght@400;600;700&family=Noto+Sans+Oriya:wght@400;600;700&family=Noto+Sans+Tamil:wght@400;600;700&family=Noto+Sans+Telugu:wght@400;600;700&display=swap" rel="stylesheet" />
        <script dangerouslySetInnerHTML={{__html: `try{document.documentElement.dataset.theme=localStorage.getItem("kriyant-theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch{}`}} />
      </head>
      <body><SessionGate>{children}</SessionGate></body>
    </html>
  );
}
