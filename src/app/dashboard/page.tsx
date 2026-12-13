"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { UserButton, useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";

const CATEGORIES = ["all", "power tools", "garden", "kitchen", "camping", "automotive", "other"] as const;
type TabKey = "all-tools" | "my-listings" | "my-requests" | "incoming-requests" | "admin";

function formatRelativeTime(tsMs: number): string {
  const diffDays = Math.max(0, Math.floor((Date.now() - tsMs) / 86_400_000));
  if (diffDays === 0) return "today";
  if (diffDays === 1) return "1 day ago";
  return `${diffDays} days ago`;
}

export default function DashboardPage() {
  const { isSignedIn } = useUser();
  const syncUser = useMutation(api.tools.syncCurrentUser);
  const profile = useQuery(api.tools.getCurrentUserProfile);

  const [tab, setTab] = useState<TabKey>("all-tools");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [statusMsg, setStatusMsg] = useState<string>("");

  // Create listing form
  const [toolName, setToolName] = useState("");
  const [toolCategory, setToolCategory] = useState<"power tools" | "garden" | "kitchen" | "camping" | "automotive" | "other">("power tools");
  const [toolCondition, setToolCondition] = useState<"like-new" | "good" | "fair">("good");
  const [toolDesc, setToolDesc] = useState("");

  // Borrow date range form per tool
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));

  useEffect(() => {
    if (isSignedIn) {
      syncUser({}).catch(() => undefined);
    }
  }, [isSignedIn, syncUser]);

  const allTools = useQuery(api.tools.listAuthenticatedTools, { category: categoryFilter });
  const myListings = useQuery(api.tools.listMyListings);
  const myRequests = useQuery(api.loans.listMyRequests);
  const incomingRequests = useQuery(api.loans.listIncomingRequests);
  const adminLoans = useQuery(
    api.loans.listAllLoansAdmin,
    profile?.role === "admin" ? {} : "skip",
  );
  const adminUsers = useQuery(
    api.tools.listUsersAdmin,
    profile?.role === "admin" ? {} : "skip",
  );

  const createTool = useMutation(api.tools.createTool);
  const deleteTool = useMutation(api.tools.deleteTool);
  const requestBorrow = useMutation(api.loans.requestBorrow);
  const respondToRequest = useMutation(api.loans.respondToRequest);
  const markReturned = useMutation(api.loans.markReturned);
  const setTrustedLender = useMutation(api.tools.setTrustedLender);

  async function handleCreateTool(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createTool({
        name: toolName,
        category: toolCategory,
        condition: toolCondition,
        shortDescription: toolDesc,
      });
      setToolName("");
      setToolDesc("");
      setStatusMsg("Tool listed successfully.");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to list tool.");
    }
  }

  async function handleBorrow(toolId: Id<"tools">) {
    try {
      await requestBorrow({ toolId, startDate, endDate });
      setStatusMsg("Borrow request submitted (n8n webhook notification queued).");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to submit borrow request.");
    }
  }

  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 20px 72px" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: "1px solid #e5e7eb",
          paddingBottom: 16,
          marginBottom: 24,
        }}
      >
        <div>
          <Link href="/" style={{ fontWeight: 800, fontSize: 20, color: "#0a0a0a", textDecoration: "none" }}>
            LendLoop
          </Link>
          <span style={{ marginLeft: 12, fontSize: 13, color: "#52525b" }}>
            Signed in as <strong>{profile?.displayName ?? "..."}</strong> ({profile?.role ?? "user"})
            {profile?.isTrustedLender ? " · Trusted Lender" : ""}
          </span>
        </div>
        <UserButton />
      </header>

      {statusMsg ? (
        <div
          style={{
            padding: "10px 14px",
            marginBottom: 18,
            borderRadius: 8,
            border: "1px solid #d1d5db",
            background: "#fafafa",
            fontSize: 13,
          }}
        >
          {statusMsg}
        </div>
      ) : null}

      <nav style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 22 }}>
        {(
          [
            ["all-tools", "All Tools"],
            ["my-listings", "My Listings"],
            ["my-requests", "My Requests"],
            ["incoming-requests", "Incoming Requests"],
            ...(profile?.role === "admin" ? [["admin", "Admin Console"] as const] : []),
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            style={{
              padding: "8px 14px",
              borderRadius: 999,
              border: "1px solid #d1d5db",
              background: tab === k ? "#0a0a0a" : "#ffffff",
              color: tab === k ? "#ffffff" : "#0a0a0a",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "all-tools" ? (
        <section>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginBottom: 16 }}>
            <label style={{ fontSize: 13 }}>
              Category:{" "}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid #d1d5db" }}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 13 }}>
              From:{" "}
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label style={{ fontSize: 13 }}>
              To:{" "}
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))", gap: 14 }}>
            {(allTools ?? []).map((t) => (
              <article
                key={t._id}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: 12,
                  padding: 16,
                  background: "#ffffff",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{t.name}</strong>
                  <span style={{ fontSize: 11, fontWeight: 700, color: t.isAvailable ? "#059669" : "#b91c1c" }}>
                    {t.isAvailable ? "AVAILABLE" : "ON LOAN"}
                  </span>
                </div>
                <p style={{ margin: "6px 0", fontSize: 12, color: "#52525b" }}>
                  {t.category} · {t.condition} condition · Lender: {t.lenderName}
                  {t.lenderTrusted ? " (Trusted Lender)" : ""}
                </p>
                <p style={{ margin: "6px 0 12px", fontSize: 13 }}>{t.shortDescription}</p>
                {t.ownerId !== profile?._id && t.isAvailable ? (
                  <button
                    type="button"
                    onClick={() => handleBorrow(t._id)}
                    style={{
                      background: "#0a0a0a",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: 8,
                      padding: "7px 12px",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Request Borrow
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "my-listings" ? (
        <section style={{ display: "grid", gap: 20 }}>
          <form
            onSubmit={handleCreateTool}
            style={{ border: "1px solid #e5e7eb", borderRadius: 12, padding: 16, display: "grid", gap: 10, maxWidth: 520 }}
          >
            <h2 style={{ margin: 0, fontSize: 16 }}>List a Tool</h2>
            <input
              required
              placeholder="Tool name (e.g. DeWalt 20V Cordless Drill)"
              value={toolName}
              onChange={(e) => setToolName(e.target.value)}
              style={{ padding: 8, border: "1px solid #d1d5db", borderRadius: 6 }}
            />
            <div style={{ display: "flex", gap: 10 }}>
              <select
                value={toolCategory}
                onChange={(e) => setToolCategory(e.target.value as typeof toolCategory)}
                style={{ padding: 8, border: "1px solid #d1d5db", borderRadius: 6, flex: 1 }}
              >
                {CATEGORIES.filter((c) => c !== "all").map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={toolCondition}
                onChange={(e) => setToolCondition(e.target.value as typeof toolCondition)}
                style={{ padding: 8, border: "1px solid #d1d5db", borderRadius: 6, flex: 1 }}
              >
                <option value="like-new">like-new</option>
                <option value="good">good</option>
                <option value="fair">fair</option>
              </select>
            </div>
            <textarea
              required
              placeholder="Short description & pickup notes"
              value={toolDesc}
              onChange={(e) => setToolDesc(e.target.value)}
              style={{ padding: 8, border: "1px solid #d1d5db", borderRadius: 6 }}
            />
            <button
              type="submit"
              style={{ background: "#0a0a0a", color: "#fff", border: "none", borderRadius: 8, padding: "9px 14px", fontWeight: 600, cursor: "pointer" }}
            >
              Publish Tool Listing
            </button>
          </form>

          <div style={{ display: "grid", gap: 10 }}>
            {(myListings ?? []).map((t) => (
              <div
                key={t._id}
                style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}
              >
                <div>
                  <strong>{t.name}</strong> ({t.category}, {t.condition}) — {t.isAvailable ? "Available" : "On Loan"}
                  <div style={{ fontSize: 12.5, color: "#52525b" }}>{t.shortDescription}</div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteTool({ toolId: t._id })}
                  style={{ border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", borderRadius: 6, padding: "6px 10px", cursor: "pointer" }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "my-requests" ? (
        <section style={{ display: "grid", gap: 12 }}>
          {(myRequests ?? []).map((loan) => (
            <div key={loan._id} style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 14 }}>
              <strong>{loan.toolName}</strong> from {loan.lenderName} ({loan.startDate} &rarr; {loan.endDate}) ·{" "}
              <strong>{loan.status.toUpperCase()}</strong>
              {loan.lastReminderAt ? (
                <div style={{ fontSize: 12, color: "#059669", marginTop: 4 }}>
                  Reminder sent {formatRelativeTime(loan.lastReminderAt)}
                </div>
              ) : null}
              {loan.automationEvents?.[0] ? (
                <div style={{ fontSize: 12, color: "#52525b", marginTop: 2 }}>
                  Automation: {loan.automationEvents[0].summary}
                </div>
              ) : null}
              {loan.status === "approved" ? (
                <button
                  type="button"
                  onClick={() => markReturned({ loanId: loan._id })}
                  style={{ marginTop: 8, background: "#0a0a0a", color: "#fff", border: "none", borderRadius: 6, padding: "6px 10px", cursor: "pointer" }}
                >
                  Mark Returned
                </button>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      {tab === "incoming-requests" ? (
        <section style={{ display: "grid", gap: 12 }}>
          {(incomingRequests ?? []).map((loan) => (
            <div key={loan._id} style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 14 }}>
              <strong>{loan.toolName}</strong> requested by {loan.borrowerName} ({loan.startDate} &rarr; {loan.endDate}) ·{" "}
              <strong>{loan.status.toUpperCase()}</strong>
              {loan.lastReminderAt ? (
                <div style={{ fontSize: 12, color: "#059669", marginTop: 4 }}>
                  Reminder sent {formatRelativeTime(loan.lastReminderAt)}
                </div>
              ) : null}
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                {loan.status === "pending" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => respondToRequest({ loanId: loan._id, decision: "approved" })}
                      style={{ background: "#059669", color: "#fff", border: "none", borderRadius: 6, padding: "6px 12px", cursor: "pointer" }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => respondToRequest({ loanId: loan._id, decision: "declined" })}
                      style={{ background: "#b91c1c", color: "#fff", border: "none", borderRadius: 6, padding: "6px 12px", cursor: "pointer" }}
                    >
                      Decline
                    </button>
                  </>
                ) : null}
                {loan.status === "approved" ? (
                  <button
                    type="button"
                    onClick={() => markReturned({ loanId: loan._id })}
                    style={{ background: "#0a0a0a", color: "#fff", border: "none", borderRadius: 6, padding: "6px 12px", cursor: "pointer" }}
                  >
                    Mark Returned
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {tab === "admin" && profile?.role === "admin" ? (
        <section style={{ display: "grid", gap: 20 }}>
          <div>
            <h2 style={{ fontSize: 16 }}>Users &amp; Trusted Lender Badges</h2>
            {(adminUsers ?? []).map((u) => (
              <div key={u._id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #f3f4f6" }}>
                <span>
                  {u.displayName} ({u.role}) — {u.isTrustedLender ? "Trusted Lender" : "Standard"}
                </span>
                <button
                  type="button"
                  onClick={() => setTrustedLender({ targetUserId: u._id, isTrusted: !u.isTrustedLender })}
                  style={{ border: "1px solid #d1d5db", background: "#fff", borderRadius: 6, padding: "4px 10px", cursor: "pointer" }}
                >
                  Toggle Trusted Lender
                </button>
              </div>
            ))}
          </div>

          <div>
            <h2 style={{ fontSize: 16 }}>All Neighborhood Loans ({(adminLoans ?? []).length})</h2>
            {(adminLoans ?? []).map((l) => (
              <div key={l._id} style={{ padding: "8px 0", borderBottom: "1px solid #f3f4f6", fontSize: 13 }}>
                <strong>{l.toolName}</strong> · {l.borrowerName} &larr; {l.lenderName} ({l.startDate} to {l.endDate}) · {l.status}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
