"use client";

import Link from "next/link";
import { SignedIn, SignedOut, SignInButton, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";

export default function HomePage() {
  const publicTools = useQuery(api.tools.listPublicTools);

  return (
    <main style={{ maxWidth: 920, margin: "0 auto", padding: "36px 20px 72px" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          paddingBottom: 20,
          borderBottom: "1px solid #e5e7eb",
          marginBottom: 36,
        }}
      >
        <div>
          <strong style={{ fontSize: 22, letterSpacing: "-0.02em" }}>LendLoop</strong>
          <p style={{ margin: "4px 0 0", color: "#52525b", fontSize: 14 }}>
            Borrow what you need. Lend what you don&apos;t.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <SignedOut>
            <SignInButton mode="modal" forceRedirectUrl="/dashboard">
              <button
                type="button"
                style={{
                  background: "#0a0a0a",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 8,
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </SignedOut>
          <SignedIn>
            <Link
              href="/dashboard"
              style={{
                background: "#0a0a0a",
                color: "#ffffff",
                borderRadius: 8,
                padding: "9px 15px",
                fontSize: 14,
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Open Lending Board &rarr;
            </Link>
            <UserButton />
          </SignedIn>
        </div>
      </header>

      <section style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 28, fontWeight: 800, margin: "0 0 8px" }}>
          Available Neighborhood Tools
        </h1>
        <p style={{ margin: 0, color: "#52525b", fontSize: 14 }}>
          Read-only preview showing tool name and category only. Sign in to view condition,
          availability windows, and submit borrow requests.
        </p>
      </section>

      <div
        style={{
          border: "1px solid #e5e7eb",
          borderRadius: 12,
          overflow: "hidden",
          background: "#ffffff",
        }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ background: "#fafafa", textAlign: "left" }}>
              <th style={{ padding: "12px 16px", borderBottom: "1px solid #e5e7eb" }}>Tool Name</th>
              <th style={{ padding: "12px 16px", borderBottom: "1px solid #e5e7eb" }}>Category</th>
            </tr>
          </thead>
          <tbody>
            {publicTools === undefined ? (
              <tr>
                <td colSpan={2} style={{ padding: 20, color: "#71717a" }}>
                  Loading available neighborhood tools...
                </td>
              </tr>
            ) : publicTools.length === 0 ? (
              <tr>
                <td colSpan={2} style={{ padding: 20, color: "#71717a" }}>
                  No tools currently available. Sign in to list the first tool on your block.
                </td>
              </tr>
            ) : (
              publicTools.map((tool) => (
                <tr key={tool._id}>
                  <td style={{ padding: "12px 16px", borderBottom: "1px solid #f3f4f6", fontWeight: 600 }}>
                    {tool.name}
                  </td>
                  <td style={{ padding: "12px 16px", borderBottom: "1px solid #f3f4f6", color: "#52525b" }}>
                    {tool.category}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
