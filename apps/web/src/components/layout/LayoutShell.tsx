"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { Navbar } from "./Navbar";

const MOBILE_NAV = [
  { href: "/", label: "Games" },
  { href: "/rooms", label: "Rooms" },
  { href: "/live", label: "Live" },
  { href: "/agent", label: "Agents" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/verify", label: "Verify" },
];

export function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isArena = pathname?.startsWith("/arena") ?? false;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Defer layout decision to avoid hydration mismatch
  // (SSR may not have the same pathname as the client during navigation)
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // During SSR and first client render: use a neutral wrapper that works for both layouts.
  // After mount, switch to the correct layout.
  if (!mounted) {
    return (
      <div className="flex h-screen w-full overflow-hidden bg-arena-bg">
        <div className="flex flex-1 flex-col overflow-hidden">
          <main className="flex-1 overflow-y-auto overflow-x-hidden scroll-smooth">
            {children}
          </main>
        </div>
      </div>
    );
  }

  // Arena pages: use the old top-navbar layout
  if (isArena) {
    return (
      <>
        <Navbar />
        <main className="min-h-screen pt-16">{children}</main>
      </>
    );
  }

  // All other pages: sidebar layout
  return (
    <div className="flex h-screen w-full overflow-hidden bg-arena-bg">
      <Sidebar />
      {/* Mobile header + nav */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="flex items-center justify-between p-4 md:hidden bg-arena-bg border-b border-arena-border sticky top-0 z-30">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded bg-neon-green/20 text-neon-green">
              <span className="font-bold text-sm">S</span>
            </div>
            <span className="font-bold text-white">SuperArcade</span>
          </div>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-arena-border text-white/60 hover:text-white hover:bg-white/5 transition-colors"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            )}
          </button>
        </div>
        {mobileMenuOpen && (
          <nav className="md:hidden bg-arena-bg border-b border-arena-border px-4 py-3 flex flex-col gap-1 z-30">
            {MOBILE_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  pathname === item.href
                    ? "bg-neon-green/10 text-neon-green"
                    : "text-white/50 hover:bg-white/5 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        <main className="flex-1 overflow-y-auto overflow-x-hidden scroll-smooth">
          {children}
        </main>
      </div>
    </div>
  );
}
