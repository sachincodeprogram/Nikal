import { useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Avatar, Badge, ConfirmDialog, LastSeen, ListState, PageHeader, Pagination, RejectDialog, Tabs, useAction, usePaginated, When } from "../components/ui";
import { deviceLabel } from "../format";
import { kycSteps } from "../kyc";
import { BLOCK_REASONS } from "../reasons";
import { navigate, Route } from "../router";
import { User } from "../types";

type Filter = "all" | "active" | "blocked";
type KycFilter = "" | "complete" | "incomplete" | "no_phone";

// Both KYC steps at a glance: the overall state, then each step.
function KycCell({ u }: { u: User }) {
  const k = kycSteps(u);
  return (
    <div className="kyc-cell">
      {k.complete ? <Badge status="verified" label="complete" /> : <Badge status="pending" label={`KYC ${k.done}/2`} />}
      <span className={k.phone ? "step ok" : "step"}>{k.phone ? "✓" : "✕"} Mobile OTP</span>
      <span className={k.identity ? "step ok" : "step"}>
        {k.identity ? "✓" : "✕"} ID{!k.identity && u.kyc?.status && u.kyc.status !== "unsubmitted" ? ` (${u.kyc.status})` : ""}
      </span>
    </div>
  );
}

export default function Users({ route }: { route: Route }) {
  const { admin } = useAuth();
  const filter = (route.query.get("filter") as Filter) || "all";
  const kyc = (route.query.get("kyc") as KycFilter) || "";
  const go = (f: Filter, k: KycFilter) => {
    const qs = new URLSearchParams({ ...(f !== "all" ? { filter: f } : {}), ...(k ? { kyc: k } : {}) }).toString();
    navigate(qs ? `/users?${qs}` : "/users");
  };
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  // Search after the admin stops typing, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const banned = filter === "blocked" ? "true" : filter === "active" ? "false" : undefined;
  const { data, loading, error, page, setPage, reload } = usePaginated<User>("/admin/users", { q, banned, kyc });
  const run = useAction(reload);
  const [blocking, setBlocking] = useState<User | null>(null);
  const [unblocking, setUnblocking] = useState<User | null>(null);

  const open = (u: User) => navigate(`/users/${u._id}`);

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Kisi bhi user pe click karke uske saare documents dekho, verify karo ya block karo."
        actions={
          <input
            className="search"
            type="search"
            placeholder="Naam, phone ya email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        }
      />
      <Tabs
        value={filter}
        onChange={(f) => go(f, kyc)}
        options={[
          { value: "all", label: "Sab users" },
          { value: "active", label: "Active" },
          { value: "blocked", label: "Blocked" },
        ]}
      />
      <Tabs
        value={kyc}
        onChange={(k) => go(filter, k)}
        options={[
          { value: "", label: "KYC: sab" },
          { value: "complete", label: "KYC complete" },
          { value: "incomplete", label: "KYC incomplete" },
          { value: "no_phone", label: "Mobile OTP baaki" },
        ]}
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      {data && data.items.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>User</th>
                <th>Account</th>
                <th>KYC</th>
                <th>Role</th>
                <th>Activity</th>
                <th>Joined</th>
                <th>Last active</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => {
                const canBlock = !u.isAdmin && u._id !== admin?._id;
                return (
                  <tr key={u._id} className="clickable" onClick={() => open(u)}>
                    <td>
                      <div className="user-cell">
                        <Avatar name={u.name} src={u.photo} size="sm" />
                        <button className="link-cell" onClick={(e) => (e.stopPropagation(), open(u))}>
                          <strong>{u.name}</strong>
                          {u.isAdmin && <span className="badge badge-info">admin</span>}
                          {u.phone && <span className="muted small">{u.phone}</span>}
                          {u.email && <span className="muted small">{u.email}</span>}
                        </button>
                      </div>
                    </td>
                    <td>
                      {u.banned ? (
                        <span title={u.banReason}>
                          <Badge status="banned" label="blocked" />
                        </span>
                      ) : (
                        <Badge status="verified" label="active" />
                      )}
                    </td>
                    <td>
                      <KycCell u={u} />
                    </td>
                    <td>
                      <div className="stack">
                        <span>{u.role === "driver" ? "Driver" : "Passenger"}</span>
                        {(u.role === "driver" || (u.drivingLicence?.status ?? "unsubmitted") !== "unsubmitted") && (
                          <span title="Driving licence">
                            <Badge status={u.drivingLicence?.status ?? "unsubmitted"} label={`DL ${u.drivingLicence?.status ?? "unsubmitted"}`} />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="counts">
                      <span className="block">
                        <strong>{u.activity?.rides ?? 0}</strong> <span className="muted">rides publish</span>
                      </span>
                      <span className="block">
                        <strong>{u.activity?.bookings ?? 0}</strong> <span className="muted">bookings</span>
                      </span>
                    </td>
                    <td>
                      <When iso={u.createdAt} />
                    </td>
                    <td>
                      <LastSeen iso={u.lastActiveAt} />
                      {u.device?.appVersion && (
                        <span className="device" title={deviceLabel(u.device)}>
                          {deviceLabel({ ...u.device, model: undefined })}
                        </span>
                      )}
                    </td>
                    <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                      <button className="btn btn-ghost btn-sm" onClick={() => open(u)}>
                        Dekho
                      </button>
                      {canBlock &&
                        (u.banned ? (
                          <button className="btn btn-ghost btn-sm" onClick={() => setUnblocking(u)}>
                            Unblock
                          </button>
                        ) : (
                          <button className="btn btn-danger-soft btn-sm" onClick={() => setBlocking(u)}>
                            Block
                          </button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}

      {blocking && (
        <RejectDialog
          title={`${blocking.name} ko block karein?`}
          warning="Block hote hi ye user app me login, ride publish ya booking nahi kar payega."
          note="Reason user ko notification me dikhega aur record me rahega."
          reasons={BLOCK_REASONS}
          confirmLabel="Block karo"
          onConfirm={(reason) => run(() => api.patch(`/admin/users/${blocking._id}/ban`, { reason }), `${blocking.name} block ho gaya`)}
          onClose={() => setBlocking(null)}
        />
      )}
      {unblocking && (
        <ConfirmDialog
          title={`${unblocking.name} ko unblock karein?`}
          checklist={[`Block ka reason dekh liya: "${unblocking.banReason || "—"}"`]}
          confirmLabel="Unblock karo"
          onConfirm={() => run(() => api.patch(`/admin/users/${unblocking._id}/unban`), `${unblocking.name} unblock ho gaya`)}
          onClose={() => setUnblocking(null)}
        />
      )}
    </>
  );
}
