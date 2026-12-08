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
import { contact, DOC_LABELS, formatDateTime, timeAgo } from "../format";
import { navigate, Route } from "../router";
import { ReviewStatus, User } from "../types";

const REASONS = [
  "Photo saaf nahi hai",
  "Selfie document ki photo se match nahi hui",
  "Document par naam profile ke naam se alag hai",
  "Document fake ya invalid hai",
];

const VIA: Record<string, string> = {
  manual: "Admin ne verify kiya",
  digilocker: "DigiLocker se",
  cashfree_dl: "DL + selfie se auto-verified",
};

export default function Kyc({ route }: { route: Route }) {
  const status = (route.query.get("status") as ReviewStatus) || "pending";
  const { data, loading, error, page, setPage, reload } = usePaginated<User>("/admin/users", { kycStatus: status });
  const run = useAction(reload);
  const [verifying, setVerifying] = useState<User | null>(null);
  const [rejecting, setRejecting] = useState<User | null>(null);

  return (
    <>
      <PageHeader
        title="KYC review"
        subtitle="Selfie ko document ki photo se milao, naam check karo, phir verify ya reject karo."
      />
      <Tabs
        value={status}
        onChange={(s) => navigate(`/kyc?status=${s}`)}
        options={[
          { value: "pending", label: "Pending" },
          { value: "verified", label: "Verified" },
          { value: "rejected", label: "Rejected" },
        ]}
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />

      <div className="review-list">
        {data?.items.map((u) => (
          <article key={u._id} className="card review-card">
            <div className="review-head">
              <div className="person">
                {u.photo ? <img className="avatar" src={u.photo} alt="" /> : <div className="avatar">{u.name[0]}</div>}
                <div>
                  <h3>{u.name}</h3>
                  <p className="muted small">
                    {contact(u)} · joined {timeAgo(u.createdAt)}
                  </p>
                </div>
              </div>
              <Badge status={u.kyc?.status ?? "unsubmitted"} />
            </div>

            <dl className="facts">
              <div>
                <dt>Document</dt>
                <dd>{DOC_LABELS[u.kyc?.docType ?? ""] ?? "—"}</dd>
              </div>
              <div>
                <dt>Number</dt>
                <dd className="mono">{u.kyc?.docNumber ?? "—"}</dd>
              </div>
              <div>
                <dt>Submit hua</dt>
                <dd>{formatDateTime(u.kyc?.submittedAt)}</dd>
              </div>
              {u.kyc?.verifiedVia && (
                <div>
                  <dt>Kaise</dt>
                  <dd>{VIA[u.kyc.verifiedVia]}</dd>
                </div>
              )}
              {u.kyc?.verifiedName && (
                <div>
                  <dt>Record par naam</dt>
                  <dd>{u.kyc.verifiedName}</dd>
                </div>
              )}
            </dl>
            {u.kyc?.rejectionReason && status === "rejected" && (
              <p className="reject-note">Reject reason: {u.kyc.rejectionReason}</p>
            )}

            <PhotoStrip
              size="lg"
              photos={[
                { label: "Selfie", url: u.kyc?.selfie },
                { label: "Document (aage)", url: u.kyc?.docPhoto },
                { label: "Document (peeche)", url: u.kyc?.docPhotoBack },
                { label: "Profile photo", url: u.photo },
              ]}
            />

            <div className="review-actions">
              {status !== "verified" && (
                <button className="btn btn-primary" onClick={() => setVerifying(u)}>
                  ✓ Verify
                </button>
              )}
              {status !== "rejected" && (
                <button className="btn btn-danger-soft" onClick={() => setRejecting(u)}>
                  Reject
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {data && data.total > 0 && <Pagination page={page} pages={data.pages} total={data.total} onChange={setPage} />}

      {verifying && (
        <ConfirmDialog
          title={`${verifying.name} ki KYC verify karein?`}
          checklist={[
            "Selfie aur document ki photo ek hi insaan ki hai",
            "Document par naam profile ke naam se milta hai",
            "Document asli lagta hai aur saaf padha ja raha hai",
          ]}
          confirmLabel="Verify karo"
          onConfirm={() => run(() => api.patch(`/admin/users/${verifying._id}/verify`), `${verifying.name} verified ✓`)}
          onClose={() => setVerifying(null)}
        />
      )}
      {rejecting && (
        <RejectDialog
          title={`${rejecting.name} ki KYC reject karein?`}
          reasons={REASONS}
          onConfirm={(reason) =>
            run(() => api.patch(`/admin/users/${rejecting._id}/reject-kyc`, { reason }), `${rejecting.name} ki KYC reject hui`)
          }
          onClose={() => setRejecting(null)}
        />
      )}
    </>
  );
}
