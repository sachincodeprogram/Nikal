import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Avatar, Badge, ConfirmDialog, Copyable, LastSeen, PhotoStrip, RejectDialog, useAction } from "../components/ui";
import { DOC_LABELS, deviceLabel, formatDate, formatDateTime, formatFull, formatInr, timeAgo } from "../format";
import { BLOCK_REASONS, KYC_REASONS, LICENCE_REASONS, VEHICLE_REASONS, VERIFIED_VIA } from "../reasons";
import { navigate } from "../router";
import { Rating, ReviewStatus, UserDetail as Detail, Vehicle } from "../types";
import { kycSteps } from "../kyc";
import { Stars } from "../components/Stars";
import { reviewDirection, tripLabel } from "./Reviews";

type DetailVehicle = Omit<Vehicle, "userId">;

// One dialog at a time; each knows what it acts on.
type Pending =
  | { kind: "block" | "unblock" | "verify-kyc" | "reject-kyc" | "verify-dl" | "reject-dl" }
  | { kind: "verify-vehicle" | "reject-vehicle"; vehicle: DetailVehicle };

/**
 * Everything about one user: a summary card with account status and the
 * block/unblock control on the left, their documents for review on the right.
 */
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
        <Breadcrumb name="—" />
        <div className="state state-error">⚠ {error}</div>
      </>
    );
  }
  if (!data) return <div className="state">Load ho raha hai…</div>;

  const { user: u, vehicles, stats, reviewsReceived = [], reviewsGiven = [] } = data;
  const kyc = u.kyc;
  const dl = u.drivingLicence;
  const bannedBy = typeof u.bannedBy === "object" ? u.bannedBy : null;
  const canBlock = !u.isAdmin && u._id !== admin?._id;
  const dlCoveredByKyc = kyc?.status === "verified" && kyc.docType === "driving_license";
  const kycStatus: ReviewStatus = kyc?.status ?? "unsubmitted";
  const dlStatus: ReviewStatus = dlCoveredByKyc ? "verified" : dl?.status ?? "unsubmitted";
  const vehicleOk = vehicles.some((v) => v.verified);
  const steps = kycSteps(u);
  const phoneStatus: ReviewStatus = steps.phone ? "verified" : "unsubmitted";
  const canDrive = steps.complete && dlStatus === "verified" && vehicleOk;

  return (
    <>
      <Breadcrumb name={u.name} />

      <div className="detail-layout">
        {/* ---------- Left: who this is, and the account controls ---------- */}
        <aside className="detail-aside">
          <section className="card summary-card">
            <div className="summary-top">
              <Avatar name={u.name} src={u.photo} size="xl" />
              <h1>{u.name}</h1>
              <LastSeen iso={u.lastActiveAt} />
              <div className="badge-row">
                {u.banned ? <Badge status="banned" label="Blocked" /> : <Badge status="verified" label="Active" />}
                {u.isAdmin && <span className="badge badge-info">Admin</span>}
                {steps.complete ? (
                  <span className="badge badge-good">✓ KYC complete</span>
                ) : (
                  <span className="badge badge-warn">KYC {steps.done}/2</span>
                )}
              </div>
            </div>

            {u.banned && (
              <div className="block-banner" role="status">
                <strong>⛔ Account blocked</strong>
                <span>{u.banReason || "Reason nahi likha gaya"}</span>
                <span className="block-meta">
                  {formatDateTime(u.bannedAt)}
                  {bannedBy ? ` · ${bannedBy.name} ne kiya` : ""}
                </span>
              </div>
            )}

            {canBlock ? (
              u.banned ? (
                <button className="btn btn-primary btn-block" onClick={() => setPending({ kind: "unblock" })}>
                  Unblock karo
                </button>
              ) : (
                <button className="btn btn-danger-outline btn-block" onClick={() => setPending({ kind: "block" })}>
                  ⛔ Block karo
                </button>
              )
            ) : (
              <p className="muted small center">
                {u.isAdmin ? "Admin account block nahi ho sakta." : "Aap apna account block nahi kar sakte."}
              </p>
            )}

            <dl className="kv">
              {u.phone && (
                <div>
                  <dt>Phone</dt>
                  <dd>
                    <Copyable text={u.phone} />
                  </dd>
                </div>
              )}
              {u.email && (
                <div>
                  <dt>Email</dt>
                  <dd>
                    <Copyable text={u.email} />
                  </dd>
                </div>
              )}
              <div>
                <dt>Role</dt>
                <dd>{u.role === "driver" ? "Driver" : "Passenger"}</dd>
              </div>
              {u.gender && (
                <div>
                  <dt>Gender</dt>
                  <dd>{GENDER[u.gender]}</dd>
                </div>
              )}
              <div>
                <dt>Joined</dt>
                <dd>
                  {formatFull(u.createdAt)} <span className="muted">· {timeAgo(u.createdAt)}</span>
                </dd>
              </div>
              <div>
                <dt>Last login</dt>
                <dd>{u.lastLoginAt ? <>{formatFull(u.lastLoginAt)} <span className="muted">· {timeAgo(u.lastLoginAt)}</span></> : <span className="muted">—</span>}</dd>
              </div>
              <div>
                <dt>Last active</dt>
                <dd>{u.lastActiveAt ? <>{formatFull(u.lastActiveAt)} <span className="muted">· {timeAgo(u.lastActiveAt)}</span></> : <span className="muted">—</span>}</dd>
              </div>
              <div>
                <dt>Device</dt>
                <dd>{deviceLabel(u.device) || <span className="muted">App ke naye version se pata chalega</span>}</dd>
              </div>
              <div>
                <dt>Rating</dt>
                <dd>{u.ratingCount ? `★ ${u.avgRating.toFixed(1)} (${u.ratingCount} reviews)` : "Abhi koi review nahi"}</dd>
              </div>
              {u.bio && (
                <div>
                  <dt>Bio</dt>
                  <dd>{u.bio}</dd>
                </div>
              )}
              <div>
                <dt>User ID</dt>
                <dd>
                  <Copyable text={u._id} mono />
                </dd>
              </div>
            </dl>
          </section>

          <section className="card">
            <h2 className="aside-title">Activity</h2>
            <div className="mini-stats">
              <div>
                <strong>{stats.ridesPublished}</strong>
                <span>Rides publish ki</span>
              </div>
              <div>
                <strong>{stats.bookingsAsPassenger}</strong>
                <span>Bookings</span>
              </div>
              <div className={stats.reportsAgainst > 0 ? "alert" : undefined}>
                <strong>{stats.reportsAgainst}</strong>
                <span>Reports</span>
              </div>
              <div>
                <strong>{u.ratingCount ?? 0}</strong>
                <span>Reviews mile</span>
              </div>
              <div>
                <strong>{stats.ratingsGiven ?? 0}</strong>
                <span>Reviews diye</span>
              </div>
              <div>
                <strong>{stats.tripsAsPassenger ?? 0}</strong>
                <span>Trips (passenger)</span>
              </div>
              <div>
                <strong>{stats.tripsAsDriver ?? 0}</strong>
                <span>Trips (driver)</span>
              </div>
              <div className={(stats.cancellations ?? 0) >= 3 ? "alert" : undefined}>
                <strong>{stats.cancellations ?? 0}</strong>
                <span>Cancellations</span>
              </div>
              <div>
                <strong>{stats.passengersCarried ?? 0}</strong>
                <span>Passengers le gaye</span>
              </div>
            </div>
            <dl className="kv kv-compact">
              <div>
                <dt>Kharch (passenger)</dt>
                <dd>{formatInr(stats.spent ?? 0)}</dd>
              </div>
              <div>
                <dt>Kamai (driver)</dt>
                <dd>{formatInr(stats.earned ?? 0)}</dd>
              </div>
              <div>
                <dt>Last booking</dt>
                <dd>{stats.lastBookingAt ? formatFull(stats.lastBookingAt) : <span className="muted">—</span>}</dd>
              </div>
              <div>
                <dt>Last ride publish</dt>
                <dd>{stats.lastRideAt ? formatFull(stats.lastRideAt) : <span className="muted">—</span>}</dd>
              </div>
            </dl>
          </section>

          <section className="card">
            <h2 className="aside-title">Booking kar sakta hai? (passenger)</h2>
            <ul className="checklist">
              <CheckItem ok={steps.phone} label="KYC 1 · Mobile OTP" status={phoneStatus} badge={steps.phone ? undefined : "not verified"} />
              <CheckItem ok={steps.identity} label="KYC 2 · ID verification" status={kycStatus} />
            </ul>
            <p className={steps.complete ? "ready ready-yes" : "ready ready-no"}>
              {steps.complete ? "✓ Ride book kar sakta hai" : "KYC complete hone tak booking nahi kar sakta"}
            </p>
          </section>

          <section className="card">
            <h2 className="aside-title">Driver bana sakta hai?</h2>
            <ul className="checklist">
              <CheckItem ok={steps.phone} label="KYC 1 · Mobile OTP" status={phoneStatus} badge={steps.phone ? undefined : "not verified"} />
              <CheckItem ok={steps.identity} label="KYC 2 · ID verification" status={kycStatus} />
              <CheckItem ok={dlStatus === "verified"} label="Driving licence" status={dlStatus} />
              <CheckItem
                ok={vehicleOk}
                label="Verified gaadi"
                status={vehicleOk ? "verified" : vehicles.length ? "pending" : "unsubmitted"}
              />
            </ul>
            <p className={canDrive ? "ready ready-yes" : "ready ready-no"}>
              {canDrive ? "✓ Ride publish kar sakta hai" : "Abhi ride publish nahi kar sakta"}
            </p>
          </section>
        </aside>

        {/* ---------- Right: documents to review ---------- */}
        <div className="detail-main">
          <section className="card doc-section">
            <div className="doc-head">
              <div>
                <h2>KYC</h2>
                <span className="muted small">Mobile OTP + ID, dono zaroori — booking aur ride publish dono ke liye</span>
              </div>
              {steps.complete ? <Badge status="verified" label="complete" /> : <Badge status="pending" label={`${steps.done}/2 steps`} />}
            </div>
            <dl className="facts">
              <div>
                <dt>Step 1 · Mobile number (OTP)</dt>
                <dd>
                  {steps.phone ? (
                    <>
                      <Badge status="verified" /> <Copyable text={u.phone!} />
                    </>
                  ) : (
                    <>
                      <Badge status="unsubmitted" label="not verified" />{" "}
                      <span className="muted small">User app me Profile → KYC se OTP verify karega</span>
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt>Step 2 · ID verification</dt>
                <dd>
                  <Badge status={kycStatus} /> <span className="muted small">Neeche documents dekho</span>
                </dd>
              </div>
            </dl>
          </section>

          <DocSection
            title="KYC Step 2 · ID verification"
            status={kycStatus}
            submittedAt={kyc?.submittedAt}
            reviewedAt={kyc?.status === "verified" || kyc?.status === "rejected" ? kyc.reviewedAt : undefined}
            empty={!kyc || kyc.status === "unsubmitted" ? "User ne abhi KYC submit nahi ki." : undefined}
          >
            {kyc && kyc.status !== "unsubmitted" && (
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
                {kyc.docType === "aadhaar" && kyc.status === "pending" && (
                  <p className="hint-note">
                    Aadhaar <strong>masked</strong> hona chahiye (sirf last 4 digit dikhein). Photo me poora number dikhe to
                    "Masked Aadhaar lagao" reason se reject karo.
                  </p>
                )}
                {kyc.status === "rejected" && kyc.rejectionReason && (
                  <p className="reject-note">Reject reason: {kyc.rejectionReason}</p>
                )}
                <PhotoStrip
                  size="lg"
                  photos={[
                    { label: "Selfie (live)", url: kyc.selfie },
                    { label: "Document — aage", url: kyc.docPhoto },
                    { label: "Document — peeche", url: kyc.docPhotoBack },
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
          </DocSection>

          <DocSection
            title="Driving licence"
            status={dlStatus}
            submittedAt={dl?.submittedAt}
            reviewedAt={dl?.status === "verified" || dl?.status === "rejected" ? dl.reviewedAt : undefined}
            empty={
              dlCoveredByKyc && (!dl || dl.status === "unsubmitted")
                ? "KYC driving licence se hui hai — alag licence ki zaroorat nahi."
                : !dl || dl.status === "unsubmitted"
                  ? "User ne abhi licence submit nahi kiya."
                  : undefined
            }
          >
            {dl && dl.status !== "unsubmitted" && (
              <>
                <dl className="facts">
                  <div>
                    <dt>Licence number</dt>
                    <dd className="mono">{dl.number ?? "—"}</dd>
                  </div>
                </dl>
                {dl.status === "rejected" && dl.rejectionReason && (
                  <p className="reject-note">Reject reason: {dl.rejectionReason}</p>
                )}
                <PhotoStrip
                  size="lg"
                  photos={[
                    { label: "Licence — aage", url: dl.photo },
                    { label: "Licence — peeche", url: dl.photoBack },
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
          </DocSection>

          <DocSection
            title={`Reviews mile (${u.ratingCount ?? 0})${u.ratingCount ? ` · ★ ${u.avgRating.toFixed(1)}` : ""}`}
            empty={reviewsReceived.length === 0 ? "Abhi tak kisi ne review nahi diya." : undefined}
          >
            <ReviewList items={reviewsReceived} who="from" />
          </DocSection>

          <DocSection
            title={`Reviews diye (${stats.ratingsGiven ?? 0})`}
            empty={reviewsGiven.length === 0 ? "Is user ne abhi tak koi review nahi diya." : undefined}
          >
            <ReviewList items={reviewsGiven} who="to" />
          </DocSection>

          <DocSection
            title={`Gaadiyan (${vehicles.length})`}
            empty={vehicles.length === 0 ? "User ne koi gaadi add nahi ki." : undefined}
          >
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
                    { label: "Plate selfie", url: v.plateSelfie },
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
          </DocSection>
        </div>
      </div>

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
            "Selfie me user ne apni ID haath me pakdi hai",
            "Document par naam profile ke naam se milta hai",
            "Document asli lagta hai aur saaf padha ja raha hai",
            ...(kyc?.docType === "aadhaar" ? ["Aadhaar masked hai (sirf last 4 digit dikh rahe hain)"] : []),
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

// Latest reviews; `who` is the other person shown on each line.
function ReviewList({ items, who }: { items: Rating[]; who: "from" | "to" }) {
  return (
    <ul className="review-list">
      {items.map((r) => {
        const other = who === "from" ? r.fromUser : r.toUser;
        return (
          <li key={r._id} className={r.stars <= 2 ? "low" : undefined}>
            <div className="review-line">
              <Stars value={r.stars} />
              {other ? (
                <button className="link" onClick={() => navigate(`/users/${other._id}`)}>
                  {who === "from" ? "by " : "to "}
                  {other.name}
                </button>
              ) : (
                <span className="muted">Deleted user</span>
              )}
              <span className="muted small">{reviewDirection(r)}</span>
              <span className="muted small push" title={formatDateTime(r.createdAt)}>
                {timeAgo(r.createdAt)}
              </span>
            </div>
            {r.comment?.trim() && <p className="review-text">“{r.comment.trim()}”</p>}
            <span className="muted small">{tripLabel(r)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Breadcrumb({ name }: { name: string }) {
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <button onClick={() => navigate("/users")}>Users</button>
      <span aria-hidden="true">/</span>
      <span>{name}</span>
    </nav>
  );
}

function DocSection({
  title,
  status,
  submittedAt,
  reviewedAt,
  empty,
  children,
}: {
  title: string;
  status?: ReviewStatus;
  submittedAt?: string;
  reviewedAt?: string;
  empty?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card doc-section">
      <div className="doc-head">
        <div>
          <h2>{title}</h2>
          {submittedAt && !empty && (
            <span className="muted small">
              Submit hua {formatFull(submittedAt)}
              {reviewedAt && ` · ${status === "rejected" ? "Reject" : "Verify"} hua ${formatFull(reviewedAt)}`}
            </span>
          )}
        </div>
        {status && <Badge status={status} />}
      </div>
      {empty ? <p className="empty-note">{empty}</p> : children}
    </section>
  );
}

const GENDER: Record<string, string> = { male: "Male", female: "Female", other: "Other" };

function CheckItem({ ok, label, status, badge }: { ok: boolean; label: string; status: ReviewStatus; badge?: string }) {
  return (
    <li className={ok ? "ok" : undefined}>
      <span className="check-mark" aria-hidden="true">
        {ok ? "✓" : status === "pending" ? "…" : status === "rejected" ? "✕" : "–"}
      </span>
      {label}
      <Badge status={status} label={badge} />
    </li>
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
          {status === "verified" ? "Verification wapas lo (reject)" : "Reject"}
        </button>
      )}
    </div>
  );
}
