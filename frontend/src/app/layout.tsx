import type { Metadata } from "next";
import "./globals.css";
import "@/styles/enterprise.css";
import { EnterpriseShell } from "@/components/chrome/EnterpriseShell";
import { LocalSessionProvider } from "@/components/Session";

export const metadata: Metadata = {
  title: "Kriyant — Enterprise Industrial Intelligence OS",
  description:
    "Unified multi-plant Digital Twin, Predictive Maintenance, Knowledge Graph, Multilingual Voice Automation, and Edge Telemetry Platform.",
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
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Noto+Sans+Devanagari:wght@400;600&family=Noto+Sans+Tamil:wght@400;600&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("kriyant-theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t;}catch(e){}`,
          }}
        />
      </head>
      <body>
        <LocalSessionProvider>
          <EnterpriseShell>{children}</EnterpriseShell>
        </LocalSessionProvider>
      </body>
    </html>
  );
}
