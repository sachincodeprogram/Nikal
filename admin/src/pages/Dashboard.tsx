import { useEffect, useState } from "react";
import { api } from "../api";
import SignupsChart from "../components/SignupsChart";
import { PageHeader } from "../components/ui";
import { formatInr, formatNum } from "../format";
import { navigate } from "../router";
import { Stats } from "../types";

export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<Stats>("/admin/stats").then(setStats).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="state state-error">⚠ {error}</div>;
  if (!stats) return <div className="state">Load ho raha hai…</div>;

  const queue = [
    { label: "KYC review", count: stats.kycPending, to: "/kyc" },
    { label: "Driving licence", count: stats.licencesPending, to: "/driver-docs?tab=licences" },
    { label: "Gaadi (RC + insurance)", count: stats.vehiclesPending, to: "/driver-docs" },
    { label: "Open reports", count: stats.openReports, to: "/reports" },
    { label: "Pending payouts", count: stats.pendingPayouts.count, to: "/payouts" },
  ];
  const waiting = queue.reduce((s, q) => s + q.count, 0);

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Nikal ka aaj ka haal" />

      <section className="card queue">
        <div className="card-head">
          <h2>Review queue</h2>
          <span className={waiting ? "badge badge-warn plain" : "badge badge-good plain"}>
            {waiting ? `${waiting} kaam baaki` : "Sab clear ✓"}
          </span>
        </div>
        <div className="queue-grid">
          {queue.map((q) => (
            <button key={q.label} className={q.count ? "queue-item has-work" : "queue-item"} onClick={() => navigate(q.to)}>
              <span className="queue-count">{q.count}</span>
              <span className="queue-label">{q.label}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="tiles">
        <Tile label="Total users" value={formatNum(stats.users)} sub={`${formatNum(stats.verifiedUsers)} ID verified`} />
        <Tile
          label="KYC complete (Mobile OTP + ID)"
          value={formatNum(stats.kycComplete)}
          sub={`${formatNum(stats.phoneUnverified)} ka mobile verified nahi`}
          to="/users?kyc=incomplete"
        />
        <Tile
          label="Ratings & reviews"
          value={stats.ratings.avg != null ? `★ ${stats.ratings.avg.toFixed(1)}` : "—"}
          sub={`${formatNum(stats.ratings.count)} reviews · ${formatNum(stats.ratings.low)} low (1–2★)`}
          to={stats.ratings.low ? "/reviews?filter=low" : "/reviews"}
        />
        <Tile label="Chal rahi rides" value={formatNum(stats.activeRides)} sub={`${formatNum(stats.completedRides)} complete hui`} />
        <Tile label="Bookings" value={formatNum(stats.bookings)} sub="confirmed + completed" />
        <Tile label="Booking value" value={formatInr(stats.gmv)} sub={`${formatInr(stats.serviceFees)} service fee`} />
        <Tile
          label="Driver payouts baaki"
          value={formatInr(stats.pendingPayouts.amount)}
          sub={`${stats.pendingPayouts.count} payouts`}
        />
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Naye users — pichhle 14 din</h2>
          <span className="muted">{formatNum(stats.signupsByDay.reduce((s, d) => s + d.count, 0))} total</span>
        </div>
        <SignupsChart data={stats.signupsByDay} />
      </section>
    </>
  );
}

function Tile({ label, value, sub, to }: { label: string; value: string; sub: string; to?: string }) {
  const body = (
    <>
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value}</span>
      <span className="tile-sub">{sub}</span>
    </>
  );
  return to ? (
    <button className="tile tile-link" onClick={() => navigate(to)}>
      {body}
    </button>
  ) : (
    <div className="tile">{body}</div>
  );
}
