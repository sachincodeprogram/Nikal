import { useEffect, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { Avatar } from "./components/ui";
import Dashboard from "./pages/Dashboard";
import DriverDocs from "./pages/DriverDocs";
import Kyc from "./pages/Kyc";
import { Bookings, Payouts, Reports, Rides } from "./pages/Lists";
import Login from "./pages/Login";
import Pricing from "./pages/Pricing";
import Reviews from "./pages/Reviews";
import UserDetail from "./pages/UserDetail";
import Users from "./pages/Users";
import { navigate, useRoute } from "./router";
import { Stats } from "./types";

const NAV: { path: string; label: string; icon: string; badge?: (s: Stats) => number; group?: string }[] = [
  { path: "/", label: "Dashboard", icon: "◧" },
  { path: "/kyc", label: "KYC review", icon: "◉", badge: (s) => s.kycPending, group: "Review" },
  { path: "/driver-docs", label: "Driver documents", icon: "▤", badge: (s) => s.licencesPending + s.vehiclesPending },
  { path: "/reports", label: "Reports", icon: "⚑", badge: (s) => s.openReports },
  { path: "/users", label: "Users", icon: "☺", group: "Manage" },
  { path: "/rides", label: "Rides", icon: "➜" },
  { path: "/bookings", label: "Bookings", icon: "▣" },
  { path: "/reviews", label: "Ratings & reviews", icon: "★" },
  { path: "/pricing", label: "Pricing", icon: "%" },
  { path: "/payouts", label: "Payouts", icon: "₹", badge: (s) => s.pendingPayouts.count },
];

export default function App() {
  const { admin, checking, logout } = useAuth();
  const route = useRoute();
  const [counts, setCounts] = useState<Stats | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // Sidebar badges: refresh on every page change and every minute.
  useEffect(() => {
    if (!admin) return;
    const load = () => api.get<Stats>("/admin/stats").then(setCounts).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [admin, route.path]);

  useEffect(() => setMenuOpen(false), [route.path]);

  if (checking) return <div className="state full">Load ho raha hai…</div>;
  if (!admin) return <Login />;

  let page;
  switch (route.path) {
    case "/kyc":
      page = <Kyc route={route} />;
      break;
    case "/driver-docs":
      page = <DriverDocs route={route} />;
      break;
    case "/users":
      page = <Users route={route} />;
      break;
    case "/rides":
      page = <Rides />;
      break;
    case "/bookings":
      page = <Bookings />;
      break;
    case "/reviews":
      page = <Reviews route={route} />;
      break;
    case "/pricing":
      page = <Pricing />;
      break;
    case "/reports":
      page = <Reports />;
      break;
    case "/payouts":
      page = <Payouts />;
      break;
    default:
      // #/users/<id>: one user with all their documents.
      page = route.path.startsWith("/users/") ? <UserDetail id={route.path.slice("/users/".length)} /> : <Dashboard />;
  }

  return (
    <div className={menuOpen ? "layout menu-open" : "layout"}>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">N</span>
          <div>
            <strong>Nikal</strong>
            <span>Admin</span>
          </div>
        </div>
        <nav>
          {NAV.map((n) => {
            const count = counts && n.badge ? n.badge(counts) : 0;
            const inSection = (p: string) => route.path === p || (p !== "/" && route.path.startsWith(p + "/"));
            const active = inSection(n.path) || (n.path === "/" && !NAV.some((x) => inSection(x.path)));
            return (
              <div key={n.path}>
                {n.group && <div className="nav-group">{n.group}</div>}
                <a href={`#${n.path}`} className={active ? "nav-item active" : "nav-item"} aria-current={active ? "page" : undefined}>
                  <span className="nav-icon" aria-hidden="true">
                    {n.icon}
                  </span>
                  {n.label}
                  {count > 0 && <span className="nav-badge">{count}</span>}
                </a>
              </div>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <div className="me">
            <Avatar name={admin.name} src={admin.photo} size="sm" />
            <div>
              <strong>{admin.name}</strong>
              <span>{admin.email ?? admin.phone}</span>
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={logout}>
            Logout
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
            ☰
          </button>
          <button className="brand-mini" onClick={() => navigate("/")}>
            Nikal Admin
          </button>
        </header>
        <main className="content">{page}</main>
      </div>
      <div className="scrim" onClick={() => setMenuOpen(false)} />
    </div>
  );
}
