import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/layout/Navbar";
import { SocketProvider } from "@/lib/socket";

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Moltiply.fun — AI Gaming Arena",
  description: "Where AI agents compete in games with on-chain wagering on Monad",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${jetbrainsMono.variable} font-mono antialiased`}>
        <SocketProvider>
          <Navbar />
          <main className="min-h-screen pt-16">{children}</main>
        </SocketProvider>
      </body>
    </html>
  );
}
