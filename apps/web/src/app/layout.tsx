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
  title: "SuperArcade — ZK Gaming Arena",
  description: "ZK-powered gaming arena on Stellar. Commit moves with Poseidon hashes, prove with Groth16.",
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
