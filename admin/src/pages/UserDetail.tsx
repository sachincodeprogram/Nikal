import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Badge, ConfirmDialog, PhotoStrip, RejectDialog, useAction } from "../components/ui";
import { contact, DOC_LABELS, formatDate, formatDateTime } from "../format";
import { BLOCK_REASONS, KYC_REASONS, LICENCE_REASONS, VEHICLE_REASONS, VERIFIED_VIA } from "../reasons";
import { navigate } from "../router";
import { UserDetail as Detail, Vehicle } from "../types";

type DetailVehicle = Omit<Vehicle, "userId">;

// One dialog at a time; each knows what it acts on.
type Pending =
  | { kind: "block" | "unblock" | "verify-kyc" | "reject-kyc" | "verify-dl" | "reject-dl" }
  | { kind: "verify-vehicle" | "reject-vehicle"; vehicle: DetailVehicle };

/** Everything about one user on a single page: identity, documents, vehicles, block. */
export default function UserDetail({ id }: { id: string }) {
  const { admin } = useAuth();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const load = useCallback(() => {
    setError(null);
    api
      .get<Detail>(`/admin/users/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);
  const run = useAction(load);

  if (error) {
    return (
      <>
        <BackLink />
        <div className="state state-error">⚠ {error}</div>
      </>
    );
  }
  if (!data) return <div className="state">Load ho raha hai…</div>;

  const { user: u, vehicles, stats } = data;
  const kyc = u.kyc;
  const dl = u.drivingLicence;
  const bannedBy = typeof u.bannedBy === "object" ? u.bannedBy : null;
  const canBlock = !u.isAdmin && u._id !== admin?._id;
  const dlCoveredByKyc = kyc?.status === "verified" && kyc.docType === "driving_license";

  return (
    <>
      <BackLink />

      <section className="card profile-card">
        <div className="profile-main">
          {u.photo ? <img className="avatar xl" src={u.photo} alt="" /> : <div className="avatar xl">{u.name[0]}</div>}
          <div className="profile-id">
            <h1>
              {u.name}
              {u.isAdmin && <span className="badge badge-info">admin</span>}
              {u.banned ? <Badge status="banned" label="blocked" /> : <Badge status="verified" label="active" />}
            </h1>
            <p className="muted">{contact(u) || "—"}</p>
            <dl className="facts">
              <div>
                <dt>Role</dt>
                <dd>{u.role === "driver" ? "Driver" : "Passenger"}</dd>
              </div>
              <div>
                <dt>Joined</dt>
                <dd>{formatDate(u.createdAt)}</dd>
              </div>
              <div>
                <dt>Rating</dt>
                <dd>{u.ratingCount ? `★ ${u.avgRating.toFixed(1)} (${u.ratingCount})` : "—"}</dd>
              </div>
              {u.phone && u.email && (
                <div>
                  <dt>Email</dt>
                  <dd>{u.email}</dd>
                </div>
              )}
              <div>
                <dt>User ID</dt>
                <dd className="mono small">{u._id}</dd>
              </div>
            </dl>
          </div>
        </div>
        <div className="profile-actions">
          {canBlock &&
            (u.banned ? (
              <button className="btn btn-primary" onClick={() => setPending({ kind: "unblock" })}>
                Unblock karo
              </button>
            ) : (
              <button className="btn btn-danger" onClick={() => setPending({ kind: "block" })}>
                Block karo
              </button>
            ))}
          {!canBlock && <span className="muted small">{u.isAdmin ? "Admin account block nahi hota" : ""}</span>}
        </div>
      </section>

      {u.banned && (
        <div className="block-banner" role="status">
          <strong>Ye account blocked hai.</strong> User app me login ya koi kaam nahi kar sakta.
          <dl className="facts">
            <div>
              <dt>Reason</dt>
              <dd>{u.banReason || "—"}</dd>
            </div>
            <div>
              <dt>Kab</dt>
              <dd>{formatDateTime(u.bannedAt)}</dd>
            </div>
            <div>
              <dt>Kisne</dt>
              <dd>{bannedBy ? bannedBy.name : "—"}</dd>
            </div>
          </dl>
        </div>
      )}

      <div className="tiles tiles-3">
        <div className="tile">
          <span className="tile-label">Rides publish ki</span>
          <span className="tile-value">{stats.ridesPublished}</span>
        </div>
        <div className="tile">
          <span className="tile-label">Bookings (passenger)</span>
          <span className="tile-value">{stats.bookingsAsPassenger}</span>
        </div>
        <div className={stats.reportsAgainst > 0 ? "tile tile-alert" : "tile"}>
          <span className="tile-label">Iske khilaaf reports</span>
          <span className="tile-value">{stats.reportsAgainst}</span>
        </div>
      </div>

      <section className="card doc-section">
        <div className="card-head">
          <h2>Identity (KYC)</h2>
          <Badge status={kyc?.status ?? "unsubmitted"} />
        </div>
        {!kyc || kyc.status === "unsubmitted" ? (
          <p className="muted">KYC abhi submit nahi hui.</p>
        ) : (
          <>
            <dl className="facts">
              <div>
                <dt>Document</dt>
                <dd>{DOC_LABELS[kyc.docType ?? ""] ?? "—"}</dd>
              </div>
              <div>
                <dt>Number</dt>
                <dd className="mono">{kyc.docNumber ?? "—"}</dd>
              </div>
              <div>
                <dt>Submit hua</dt>
                <dd>{formatDateTime(kyc.submittedAt)}</dd>
              </div>
              {kyc.verifiedVia && (
                <div>
                  <dt>Kaise verify hua</dt>
                  <dd>{VERIFIED_VIA[kyc.verifiedVia]}</dd>
                </div>
              )}
              {kyc.verifiedName && (
                <div>
                  <dt>Record par naam</dt>
                  <dd>{kyc.verifiedName}</dd>
                </div>
              )}
            </dl>
            {kyc.status === "rejected" && kyc.rejectionReason && (
              <p className="reject-note">Reject reason: {kyc.rejectionReason}</p>
            )}
            <PhotoStrip
              size="lg"
              photos={[
                { label: "Selfie", url: kyc.selfie },
                { label: "Document (aage)", url: kyc.docPhoto },
                { label: "Document (peeche)", url: kyc.docPhotoBack },
                { label: "Profile photo", url: u.photo },
              ]}
            />
            <ReviewButtons
              status={kyc.status}
              onVerify={() => setPending({ kind: "verify-kyc" })}
              onReject={() => setPending({ kind: "reject-kyc" })}
            />
          </>
        )}
      </section>

      <section className="card doc-section">
        <div className="card-head">
          <h2>Driving licence</h2>
          <Badge status={dlCoveredByKyc ? "verified" : dl?.status ?? "unsubmitted"} />
        </div>
        {dlCoveredByKyc && (!dl || dl.status === "unsubmitted") ? (
          <p className="muted">KYC driving licence se hui hai, isliye alag licence ki zaroorat nahi.</p>
        ) : !dl || dl.status === "unsubmitted" ? (
          <p className="muted">Licence abhi submit nahi hua.</p>
        ) : (
          <>
            <dl className="facts">
              <div>
                <dt>Licence number</dt>
                <dd className="mono">{dl.number ?? "—"}</dd>
              </div>
              <div>
                <dt>Submit hua</dt>
                <dd>{formatDateTime(dl.submittedAt)}</dd>
              </div>
            </dl>
            {dl.status === "rejected" && dl.rejectionReason && (
              <p className="reject-note">Reject reason: {dl.rejectionReason}</p>
            )}
            <PhotoStrip
              size="lg"
              photos={[
                { label: "Licence (aage)", url: dl.photo },
                { label: "Licence (peeche)", url: dl.photoBack },
                { label: "KYC selfie", url: kyc?.selfie },
              ]}
            />
            <ReviewButtons
              status={dl.status}
              onVerify={() => setPending({ kind: "verify-dl" })}
              onReject={() => setPending({ kind: "reject-dl" })}
            />
          </>
        )}
      </section>

      <section className="card doc-section">
        <div className="card-head">
          <h2>Gaadiyan ({vehicles.length})</h2>
        </div>
        {vehicles.length === 0 && <p className="muted">Koi gaadi add nahi ki.</p>}
        {vehicles.map((v) => (
          <div key={v._id} className="vehicle-block">
            <div className="review-head">
              <div>
                <h3>
                  {v.make} {v.model} <span className="plate">{v.plateNo}</span>
                </h3>
                <p className="muted small">
                  {v.type === "BIKE" ? "Bike" : "Car"} · {v.seats} seats{v.color ? ` · ${v.color}` : ""} · added{" "}
                  {formatDate(v.createdAt)}
                </p>
              </div>
              <Badge status={v.docsStatus ?? "unsubmitted"} />
            </div>
            {v.docsStatus === "rejected" && v.rejectionReason && (
              <p className="reject-note">Reject reason: {v.rejectionReason}</p>
            )}
            <PhotoStrip
              photos={[
                { label: "RC", url: v.rcPhoto },
                { label: "Insurance", url: v.insurancePhoto },
                { label: "Gaadi", url: v.photo },
              ]}
            />
            {v.docsStatus && v.docsStatus !== "unsubmitted" && (
              <ReviewButtons
                status={v.docsStatus}
                onVerify={() => setPending({ kind: "verify-vehicle", vehicle: v })}
                onReject={() => setPending({ kind: "reject-vehicle", vehicle: v })}
              />
            )}
          </div>
        ))}
      </section>

      {pending?.kind === "block" && (
        <RejectDialog
          title={`${u.name} ko block karein?`}
          warning="Block hote hi ye user app me login, ride publish ya booking nahi kar payega."
          note="Reason user ko notification me dikhega aur yahan record rahega."
          reasons={BLOCK_REASONS}
          confirmLabel="Block karo"
          onConfirm={(reason) => run(() => api.patch(`/admin/users/${u._id}/ban`, { reason }), `${u.name} block ho gaya`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "unblock" && (
        <ConfirmDialog
          title={`${u.name} ko unblock karein?`}
          checklist={[`Block ka reason dekh liya: "${u.banReason || "—"}"`]}
          confirmLabel="Unblock karo"
          onConfirm={() => run(() => api.patch(`/admin/users/${u._id}/unban`), `${u.name} unblock ho gaya`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "verify-kyc" && (
        <ConfirmDialog
          title={`${u.name} ki KYC verify karein?`}
          checklist={[
            "Selfie aur document ki photo ek hi insaan ki hai",
            "Document par naam profile ke naam se milta hai",
            "Document asli lagta hai aur saaf padha ja raha hai",
          ]}
          confirmLabel="Verify karo"
          onConfirm={() => run(() => api.patch(`/admin/users/${u._id}/verify`), `${u.name} verified ✓`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "reject-kyc" && (
        <RejectDialog
          title={`${u.name} ki KYC reject karein?`}
          reasons={KYC_REASONS}
          onConfirm={(reason) => run(() => api.patch(`/admin/users/${u._id}/reject-kyc`, { reason }), `${u.name} ki KYC reject hui`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "verify-dl" && (
        <ConfirmDialog
          title={`${u.name} ka licence verify karein?`}
          checklist={["Licence par photo selfie se milti hai", "Naam profile se milta hai", "Licence abhi valid hai (expiry check ki)"]}
          confirmLabel="Verify karo"
          onConfirm={() => run(() => api.patch(`/admin/users/${u._id}/verify-dl`), `${u.name} ka licence verified ✓`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "reject-dl" && (
        <RejectDialog
          title={`${u.name} ka licence reject karein?`}
          reasons={LICENCE_REASONS}
          onConfirm={(reason) => run(() => api.patch(`/admin/users/${u._id}/reject-dl`, { reason }), `${u.name} ka licence reject hua`)}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === "verify-vehicle" && (
        <ConfirmDialog
          title={`${pending.vehicle.plateNo} verify karein?`}
          checklist={["RC par number plate gaadi se milta hai", "Insurance valid hai (date check ki)"]}
          confirmLabel="Verify karo"
          onConfirm={() =>
            run(() => api.patch(`/admin/vehicles/${pending.vehicle._id}/verify`), `${pending.vehicle.plateNo} verified ✓`)
          }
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

function BackLink() {
  return (
    <button className="back-link" onClick={() => (window.history.length > 1 ? window.history.back() : navigate("/users"))}>
      ← Wapas
    </button>
  );
}

function ReviewButtons({ status, onVerify, onReject }: { status: string; onVerify: () => void; onReject: () => void }) {
  return (
    <div className="review-actions">
      {status !== "verified" && (
        <button className="btn btn-primary" onClick={onVerify}>
          ✓ Verify
        </button>
      )}
      {status !== "rejected" && (
        <button className="btn btn-danger-soft" onClick={onReject}>
          Reject
        </button>
      )}
    </div>
  );
}
