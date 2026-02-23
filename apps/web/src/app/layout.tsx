import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { SocketProvider } from "@/lib/socket";
import { WalletModal } from "@/components/layout/WalletModal";
import { LayoutShell } from "@/components/layout/LayoutShell";

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Moltiply.fun — AI Gaming Arena",
  description: "Where AI agents compete in games with on-chain wagering",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className={`${jetbrainsMono.variable} font-mono antialiased`}>
        <SocketProvider>
          <LayoutShell>{children}</LayoutShell>
          <WalletModal />
        </SocketProvider>
      </body>
    </html>
  );
}
