import { useEffect, useState } from "react";
import { api } from "../api";
import { Badge, ConfirmDialog, ListState, PageHeader, Pagination, PhotoStrip, Dialog, useAction, usePaginated } from "../components/ui";
import { contact, DOC_LABELS, formatDate } from "../format";
import { navigate } from "../router";
import { User } from "../types";

export default function Users() {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  // Search after the admin stops typing, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const { data, loading, error, page, setPage, reload } = usePaginated<User>("/admin/users", { q });
  const run = useAction(reload);
  const [banning, setBanning] = useState<User | null>(null);
  const [viewing, setViewing] = useState<User | null>(null);

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Naam, phone ya email se dhoondho."
        actions={
          <input
            className="search"
            type="search"
            placeholder="Search users…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        }
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      {data && data.items.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>KYC</th>
                <th>Licence</th>
                <th className="num">Rating</th>
                <th>Joined</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => (
                <tr key={u._id}>
                  <td>
                    <button className="link-cell" onClick={() => setViewing(u)}>
                      <strong>{u.name}</strong>
                      {u.isAdmin && <span className="badge badge-info">admin</span>}
                      <span className="muted small">{contact(u)}</span>
                    </button>
                  </td>
                  <td>{u.role === "driver" ? "Driver" : "Passenger"}</td>
                  <td>
                    <Badge status={u.banned ? "banned" : u.kyc?.status ?? "unsubmitted"} />
                  </td>
                  <td>
                    <Badge status={u.drivingLicence?.status ?? "unsubmitted"} />
                  </td>
                  <td className="num">
                    {u.ratingCount ? `★ ${u.avgRating.toFixed(1)} (${u.ratingCount})` : "—"}
                  </td>
                  <td>{formatDate(u.createdAt)}</td>
                  <td className="row-actions">
                    {u.kyc?.status === "pending" && (
                      <button className="btn btn-ghost btn-sm" onClick={() => navigate("/kyc")}>
                        Review KYC
                      </button>
                    )}
                    {!u.isAdmin &&
                      (u.banned ? (
                        <button className="btn btn-ghost btn-sm" onClick={() => run(() => api.patch(`/admin/users/${u._id}/unban`), `${u.name} unban hua`)}>
                          Unban
                        </button>
                      ) : (
                        <button className="btn btn-danger-soft btn-sm" onClick={() => setBanning(u)}>
                          Ban
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}

      {banning && (
        <ConfirmDialog
          title={`${banning.name} ko ban karein?`}
          checklist={["Ban hone par ye user app use nahi kar payega"]}
          confirmLabel="Ban karo"
          danger
          onConfirm={() => run(() => api.patch(`/admin/users/${banning._id}/ban`), `${banning.name} ban hua`)}
          onClose={() => setBanning(null)}
        />
      )}
      {viewing && (
        <Dialog title={viewing.name} onClose={() => setViewing(null)}>
          <dl className="facts">
            <div>
              <dt>Contact</dt>
              <dd>{contact(viewing)}</dd>
            </div>
            <div>
              <dt>KYC</dt>
              <dd>
                <Badge status={viewing.kyc?.status ?? "unsubmitted"} />{" "}
                {DOC_LABELS[viewing.kyc?.docType ?? ""] ?? ""} {viewing.kyc?.docNumber ?? ""}
              </dd>
            </div>
            <div>
              <dt>Driving licence</dt>
              <dd>
                <Badge status={viewing.drivingLicence?.status ?? "unsubmitted"} /> {viewing.drivingLicence?.number ?? ""}
              </dd>
            </div>
            <div>
              <dt>Joined</dt>
              <dd>{formatDate(viewing.createdAt)}</dd>
            </div>
          </dl>
          <PhotoStrip
            photos={[
              { label: "Profile", url: viewing.photo },
              { label: "Selfie", url: viewing.kyc?.selfie },
              { label: "ID (aage)", url: viewing.kyc?.docPhoto },
              { label: "ID (peeche)", url: viewing.kyc?.docPhotoBack },
              { label: "DL (aage)", url: viewing.drivingLicence?.photo },
              { label: "DL (peeche)", url: viewing.drivingLicence?.photoBack },
            ]}
          />
          <div className="dialog-actions">
            <button className="btn btn-ghost" onClick={() => setViewing(null)}>
              Band karo
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
