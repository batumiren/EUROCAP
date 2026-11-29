"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { AuthUser } from "@/lib/auth";

const links = [
  ["/inventory", "ინვენტარი", "▦"], ["/inspections", "შემოწმება", "✓"],
  ["/transfers", "გადაადგილება", "⇄"], ["/settings", "პარამეტრები", "⚙"],
];
export function Sidebar({ user }: { user: AuthUser }) {
  const path = usePathname();
  const [expanded, setExpanded] = useState(true);
  const [error, setError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  async function logout() {
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("გამოსვლა ვერ მოხერხდა.");
      window.location.assign("/login");
    } catch (error) { setError(error instanceof Error ? error.message : "გამოსვლა ვერ მოხერხდა."); setLoggingOut(false); }
  }
  const toggleLabel = expanded ? "მენიუს დაკეცვა" : "მენიუს გაშლა";
  return <aside className={`shrink-0 border-b bg-slate-950 text-white md:min-h-screen md:border-b-0 md:border-r ${expanded ? "md:w-64" : "md:w-14"}`}>
    <div className="md:sticky md:top-0">
      <div className={`flex items-center gap-2 ${expanded ? "h-20 justify-between px-4" : "h-14 justify-between px-4 md:justify-center md:px-0"}`}>
        <div className={expanded ? undefined : "md:hidden"}><strong className="text-lg tracking-wide">EURO Inventory</strong><p className="text-xs text-slate-400">ინვენტარის მართვა</p></div>
        <button type="button" aria-label={toggleLabel} aria-expanded={expanded} aria-controls="sidebar-menu" title={toggleLabel} onClick={() => setExpanded(value => !value)} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /><path d={expanded ? "m16 9-3 3 3 3" : "m13 9 3 3-3 3"} />
          </svg>
        </button>
      </div>
      <div id="sidebar-menu" hidden={!expanded}>
        <nav className="flex flex-wrap gap-1 px-3 pb-3 md:block md:space-y-1 md:pb-0">
          {links.filter(([href]) => user.role === "admin" || href === "/inspections").map(([href, label, icon]) => <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${path.startsWith(href) ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}><span aria-hidden="true" className="w-5 text-center text-base">{icon}</span>{label}</Link>)}
        </nav>
        <div className="px-6 py-5"><p className="mb-2 text-sm text-slate-400">{user.username}</p><button type="button" disabled={loggingOut} onClick={logout} className="text-sm font-semibold text-white hover:underline">{loggingOut ? "მიმდინარეობს..." : "გამოსვლა"}</button>{error && <p className="mt-2 text-xs text-red-300" role="alert">{error}</p>}</div>
      </div>
    </div>
  </aside>;
}
