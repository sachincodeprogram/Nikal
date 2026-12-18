import { useState } from "react";
import { api } from "../api";
import { Badge, ConfirmDialog, ListState, PageHeader, Pagination, Tabs, useAction, usePaginated, When } from "../components/ui";
import { contact, formatFull, formatInr, timeAgo } from "../format";
import { navigate } from "../router";
import { Booking, Cancellation, Payout, Report, Ride } from "../types";

const CANCELLED_BY: Record<string, string> = { passenger: "Passenger", driver: "Driver", admin: "Admin", system: "Auto" };

// Who cancelled and why, under the status badge.
function CancelReason({ c }: { c?: Cancellation }) {
  if (!c?.reasonLabel) return null;
  const by = c.rideCancelled ? "Driver (ride cancel)" : CANCELLED_BY[c.by ?? ""] ?? "—";
  return (
    <span className="muted small block" title={c.note ? `Note: ${c.note}` : undefined}>
      {by}: {c.reasonLabel}
      {c.late ? " · late" : ""}
      {c.note ? " · note" : ""}
      {c.at && <span className="block">{formatFull(c.at)}</span>}
    </span>
  );
}

// Name (opens the user), then phone and email.
function PersonCell({ p }: { p: { _id: string; name: string; phone?: string; email?: string } | null }) {
  if (!p) return <>—</>;
  return (
    <>
      <button className="link-cell nowrap" onClick={() => navigate(`/users/${p._id}`)}>
        <strong>{p.name}</strong>
      </button>
      {p.phone && <span className="muted small block">{p.phone}</span>}
      {p.email && <span className="muted small block">{p.email}</span>}
      {!p.phone && !p.email && <span className="muted small block">{contact(p)}</span>}
    </>
  );
}

/* ---------- Rides ---------- */

export function Rides() {
  const [status, setStatus] = useState("");
  const { data, loading, error, page, setPage } = usePaginated<Ride>("/admin/rides", { status });
  return (
    <>
      <PageHeader title="Rides" subtitle="Saari published rides." />
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          { value: "", label: "Sab" },
          { value: "active", label: "Active" },
          { value: "full", label: "Full" },
          { value: "started", label: "Started" },
          { value: "completed", label: "Completed" },
          { value: "cancelled", label: "Cancelled" },
          { value: "expired", label: "Expired" },
        ]}
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      {data && data.items.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Route</th>
                <th>Departure</th>
                <th>Driver</th>
                <th>Gaadi</th>
                <th className="num">Seats</th>
                <th className="num">Price/seat</th>
                <th>Status</th>
                <th>Publish hui</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r._id}>
                  <td className="route">
                    {r.from.name} <span className="muted">→</span> {r.to.name}
                  </td>
                  <td>
                    <When iso={r.departureAt} />
                  </td>
                  <td>
                    <PersonCell p={r.driverId} />
                  </td>
                  <td>
                    {r.vehicleId ? `${r.vehicleId.make} ${r.vehicleId.model}` : "—"}
                    <span className="muted small block">
                      {[r.vehicleId?.plateNo, r.vehicleId?.color].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td className="num">
                    {r.seatsTotal - r.seatsLeft}/{r.seatsTotal}
                  </td>
                  <td className="num">{formatInr(r.pricePerSeat)}</td>
                  <td>
                    <Badge status={r.status} />
                    <CancelReason c={r.cancellation} />
                  </td>
                  <td>
                    <When iso={r.createdAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}
    </>
  );
}

/* ---------- Bookings ---------- */

export function Bookings() {
  const [status, setStatus] = useState("");
  const { data, loading, error, page, setPage } = usePaginated<Booking>("/admin/bookings", { status });
  return (
    <>
      <PageHeader title="Bookings" subtitle="Passengers ki saari bookings." />
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          { value: "", label: "Sab" },
          { value: "pending", label: "Pending" },
          { value: "confirmed", label: "Confirmed" },
          { value: "completed", label: "Completed" },
          { value: "cancelled", label: "Cancelled" },
          { value: "rejected", label: "Rejected" },
        ]}
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      {data && data.items.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Route</th>
                <th>Departure</th>
                <th>Passenger</th>
                <th>Driver</th>
                <th className="num">Seats</th>
                <th className="num">Amount</th>
                <th>Status</th>
                <th>Timeline</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((b) => (
                <tr key={b._id}>
                  <td className="route">
                    {b.rideId ? (
                      <>
                        {b.rideId.from.name} <span className="muted">→</span> {b.rideId.to.name}
                        {(b.pickup?.name || b.drop?.name) && (
                          <span className="muted small block">
                            Safar: {b.pickup?.name ?? b.rideId.from.name} → {b.drop?.name ?? b.rideId.to.name}
                          </span>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <When iso={b.rideId?.departureAt} />
                  </td>
                  <td>
                    <PersonCell p={b.passengerId} />
                  </td>
                  <td>
                    <PersonCell p={b.driverId} />
                  </td>
                  <td className="num">{b.seats}</td>
                  <td className="num">{formatInr(b.amount)}</td>
                  <td>
                    <Badge status={b.status} />
                    <CancelReason c={b.cancellation} />
                  </td>
                  <td>
                    <ul className="timeline">
                      <li title={formatFull(b.createdAt)}>
                        <span>Booked</span> {formatFull(b.createdAt)}
                      </li>
                      {b.respondedAt && (
                        <li title={formatFull(b.respondedAt)}>
                          <span>{b.status === "rejected" ? "Rejected" : "Confirmed"}</span> {formatFull(b.respondedAt)}
                        </li>
                      )}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}
    </>
  );
}

/* ---------- Reports ---------- */

export function Reports() {
  const [status, setStatus] = useState("open");
  const { data, loading, error, page, setPage, reload } = usePaginated<Report>("/admin/reports", { status });
  const run = useAction(reload);
  return (
    <>
      <PageHeader title="Reports" subtitle="Users ki shikayatein. Zaroorat ho toh Users page se ban karo." />
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          { value: "open", label: "Open" },
          { value: "resolved", label: "Resolved" },
          { value: "dismissed", label: "Dismissed" },
          { value: "", label: "Sab" },
        ]}
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      <div className="review-list">
        {data?.items.map((r) => (
          <article key={r._id} className="card review-card">
            <div className="review-head">
              <div>
                <h3>
                  {r.reporterId?.name ?? "—"} <span className="muted">ne report kiya</span> {r.reportedId?.name ?? "—"}
                </h3>
                <p className="muted small">
                  {contact(r.reporterId)} → {contact(r.reportedId)} · {timeAgo(r.createdAt)}
                </p>
              </div>
              <Badge status={r.status} />
            </div>
            <blockquote className="quote">{r.reason}</blockquote>
            {(r.status === "open" || r.status === "reviewing") && (
              <div className="review-actions">
                <button className="btn btn-primary" onClick={() => run(() => api.patch(`/admin/reports/${r._id}/resolve`), "Report resolve hua")}>
                  Resolve
                </button>
                <button className="btn btn-ghost" onClick={() => run(() => api.patch(`/admin/reports/${r._id}/dismiss`), "Report dismiss hua")}>
                  Dismiss
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}
    </>
  );
}

/* ---------- Payouts ---------- */

export function Payouts() {
  const [status, setStatus] = useState("pending");
  const { data, loading, error, page, setPage, reload } = usePaginated<Payout>("/admin/payouts", { status });
  const run = useAction(reload);
  const [paying, setPaying] = useState<Payout | null>(null);
  return (
    <>
      <PageHeader title="Payouts" subtitle="Driver ko UPI par paisa bhejo, phir yahan 'Paid' mark karo." />
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          { value: "pending", label: "Pending" },
          { value: "paid", label: "Paid" },
        ]}
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      {data && data.items.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Driver</th>
                <th>Period</th>
                <th>UPI ID</th>
                <th className="num">Amount</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p._id}>
                  <td>
                    {p.driverId?.name ?? "—"}
                    <span className="muted small block">{contact(p.driverId)}</span>
                  </td>
                  <td>{p.period}</td>
                  <td>
                    <span className="mono">{p.upiId}</span>
                    <button className="btn btn-ghost btn-sm copy" onClick={() => navigator.clipboard.writeText(p.upiId)}>
                      Copy
                    </button>
                  </td>
                  <td className="num">
                    <strong>{formatInr(p.amount)}</strong>
                  </td>
                  <td>
                    <Badge status={p.status} />
                  </td>
                  <td className="row-actions">
                    {p.status === "pending" && (
                      <button className="btn btn-primary btn-sm" onClick={() => setPaying(p)}>
                        Mark paid
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}
      {paying && (
        <ConfirmDialog
          title={`${paying.driverId?.name ?? "Driver"} ko ${formatInr(paying.amount)} paid mark karein?`}
          checklist={[`${paying.upiId} par ${formatInr(paying.amount)} bhej diya hai`]}
          confirmLabel="Paid mark karo"
          onConfirm={() => run(() => api.patch(`/admin/payouts/${paying._id}/mark-paid`), "Payout paid mark hua")}
          onClose={() => setPaying(null)}
        />
      )}
    </>
  );
}
