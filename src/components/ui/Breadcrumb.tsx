"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React from "react";

type Crumb = {
  label: string;
  href?: string;
};

interface Props {
  items: Crumb[];
  className?: string;
}

// Renders: Ana Sayfa / ...items
export default function Breadcrumb({ items, className = "" }: Props) {
  const line = usePathname()?.startsWith('/otobus-hatlari/');
  const crumbs: Crumb[] = [{ label: "Ana Sayfa", href: "/" }, ...items];
  return (
    <nav className={`flex flex-wrap items-center text-xs text-gray-600 ${className}`} aria-label="Breadcrumb">
      {crumbs.map((c, idx) => (
        <React.Fragment key={c.href || c.label}>
          {idx > 0 && <span className="mx-2">/</span>}
          {c.href ? (
            <Link href={c.href} prefetch={line ? false : undefined} className="hover:text-brand-soft-blue">
              {c.label}
            </Link>
          ) : (
            <span className="break-words text-gray-900">{c.label}</span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}
