import { useState } from "react";
import { api } from "../api";
import {
  Badge,
  ConfirmDialog,
  ListState,
  PageHeader,
  Pagination,
  PhotoStrip,
  RejectDialog,
  Tabs,
  useAction,
  usePaginated,
} from "../components/ui";
import { contact, formatDateTime, timeAgo } from "../format";
import { navigate, Route } from "../router";
import { LICENCE_REASONS, VEHICLE_REASONS } from "../reasons";
import { ReviewStatus, User, Vehicle } from "../types";


type Kind = "vehicles" | "licences";
type Pending =
  | { kind: "verify-vehicle" | "reject-vehicle"; vehicle: Vehicle }
  | { kind: "verify-licence" | "reject-licence"; user: User };

export default function DriverDocs({ route }: { route: Route }) {
  const tab = (route.query.get("tab") as Kind) || "vehicles";
  const status = (route.query.get("status") as ReviewStatus) || "pending";
  const go = (t: Kind, s: ReviewStatus) => navigate(`/driver-docs?tab=${t}&status=${s}`);

  return (
    <>
      <PageHeader
        title="Driver documents"
        subtitle="Ride publish karne ke liye driver ka licence aur gaadi (RC + insurance) verified hone chahiye."
      />
      <Tabs
        value={tab}
        onChange={(t) => go(t, status)}
        options={[
          { value: "vehicles", label: "Gaadi (RC + insurance)" },
          { value: "licences", label: "Driving licence" },
        ]}
      />
      <Tabs
        value={status}
        onChange={(s) => go(tab, s)}
        options={[
          { value: "pending", label: "Pending" },
          { value: "verified", label: "Verified" },
          { value: "rejected", label: "Rejected" },
        ]}
      />
      {tab === "vehicles" ? <Vehicles status={status} /> : <Licences status={status} />}
    </>
  );
}

function Vehicles({ status }: { status: ReviewStatus }) {
  const { data, loading, error, page, setPage, reload } = usePaginated<Vehicle>("/admin/vehicles", { docsStatus: status });
  const run = useAction(reload);
  const [pending, setPending] = useState<Pending | null>(null);

  return (
    <>
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      <div className="review-list">
        {data?.items.map((v) => (
          <article key={v._id} className="card review-card">
            <div className="review-head">
              <div>
                <h3>
                  {v.make} {v.model} <span className="plate">{v.plateNo}</span>
                </h3>
                <p className="muted small">
                  {v.type === "BIKE" ? "Bike" : "Car"} · {v.seats} seats{v.color ? ` · ${v.color}` : ""} · owner{" "}
                  {v.userId ? (
                    <a className="name-link" href={`#/users/${v.userId._id}`}>
                      <strong>{v.userId.name}</strong>
                    </a>
                  ) : (
                    <strong>—</strong>
                  )} ({contact(v.userId)}) · {timeAgo(v.createdAt)}
                </p>
              </div>
              <Badge status={v.docsStatus ?? "unsubmitted"} />
            </div>
            {v.rejectionReason && status === "rejected" && <p className="reject-note">Reject reason: {v.rejectionReason}</p>}
            <PhotoStrip
              size="lg"
              photos={[
                { label: "RC", url: v.rcPhoto },
                { label: "Insurance", url: v.insurancePhoto },
                { label: "Plate selfie", url: v.plateSelfie },
                { label: "Gaadi", url: v.photo },
              ]}
            />
            <div className="review-actions">
              {status !== "verified" && (
                <button className="btn btn-primary" onClick={() => setPending({ kind: "verify-vehicle", vehicle: v })}>
                  ✓ Verify
                </button>
              )}
              {status !== "rejected" && (
                <button className="btn btn-danger-soft" onClick={() => setPending({ kind: "reject-vehicle", vehicle: v })}>
                  Reject
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}

      {pending?.kind === "verify-vehicle" && (
        <ConfirmDialog
          title={`${pending.vehicle.plateNo} verify karein?`}
          checklist={[
            `RC par number ${pending.vehicle.plateNo} hai`,
            "Insurance abhi valid hai (expiry date check ki)",
            "Gaadi ka model RC se milta hai",
            "Plate selfie me driver aur number plate dono saaf dikh rahe hain",
          ]}
          confirmLabel="Verify karo"
          onConfirm={() => run(() => api.patch(`/admin/vehicles/${pending.vehicle._id}/verify`), `${pending.vehicle.plateNo} verified ✓`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "reject-vehicle" && (
        <RejectDialog
          title={`${pending.vehicle.plateNo} reject karein?`}
          reasons={VEHICLE_REASONS}
          onConfirm={(reason) =>
            run(() => api.patch(`/admin/vehicles/${pending.vehicle._id}/reject`, { reason }), `${pending.vehicle.plateNo} reject hui`)
          }
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}

function Licences({ status }: { status: ReviewStatus }) {
  const { data, loading, error, page, setPage, reload } = usePaginated<User>("/admin/driving-licences", { status });
  const run = useAction(reload);
  const [pending, setPending] = useState<Pending | null>(null);

  return (
    <>
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      <div className="review-list">
        {data?.items.map((u) => (
          <article key={u._id} className="card review-card">
            <div className="review-head">
              <div>
                <h3>
                    <a className="name-link" href={`#/users/${u._id}`} title="Saare documents dekho">
                      {u.name}
                    </a>
                  </h3>
                <p className="muted small">
                  {contact(u)} · DL <span className="mono">{u.drivingLicence?.number}</span> · submit{" "}
                  {formatDateTime(u.drivingLicence?.submittedAt)}
                </p>
              </div>
              <Badge status={u.drivingLicence?.status ?? "unsubmitted"} />
            </div>
            {u.drivingLicence?.rejectionReason && status === "rejected" && (
              <p className="reject-note">Reject reason: {u.drivingLicence.rejectionReason}</p>
            )}
            <PhotoStrip
              size="lg"
              photos={[
                { label: "Licence (aage)", url: u.drivingLicence?.photo },
                { label: "Licence (peeche)", url: u.drivingLicence?.photoBack },
                { label: "KYC selfie", url: u.kyc?.selfie },
                { label: "Profile photo", url: u.photo },
              ]}
            />
            <div className="review-actions">
              {status !== "verified" && (
                <button className="btn btn-primary" onClick={() => setPending({ kind: "verify-licence", user: u })}>
                  ✓ Verify
                </button>
              )}
              {status !== "rejected" && (
                <button className="btn btn-danger-soft" onClick={() => setPending({ kind: "reject-licence", user: u })}>
                  Reject
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}

      {pending?.kind === "verify-licence" && (
        <ConfirmDialog
          title={`${pending.user.name} ka licence verify karein?`}
          checklist={[
            "Licence par photo selfie se milti hai",
            "Naam profile se milta hai",
            "Licence abhi valid hai (expiry check ki)",
          ]}
          confirmLabel="Verify karo"
          onConfirm={() => run(() => api.patch(`/admin/users/${pending.user._id}/verify-dl`), `${pending.user.name} ka licence verified ✓`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "reject-licence" && (
        <RejectDialog
          title={`${pending.user.name} ka licence reject karein?`}
          reasons={LICENCE_REASONS}
          onConfirm={(reason) =>
            run(() => api.patch(`/admin/users/${pending.user._id}/reject-dl`, { reason }), `${pending.user.name} ka licence reject hua`)
          }
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}
