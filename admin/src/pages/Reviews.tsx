import { Avatar, ListState, PageHeader, Pagination, Tabs, usePaginated } from "../components/ui";
import { Stars } from "../components/Stars";
import { formatDate, formatDateTime, timeAgo } from "../format";
import { navigate, Route } from "../router";
import { Rating } from "../types";

type Filter = "all" | "low" | "comments";

// Which side of the trip wrote the review.
export function reviewDirection(r: Rating) {
  const fromId = r.fromUser?._id;
  if (!fromId || !r.bookingId) return "";
  return String(r.bookingId.driverId) === String(fromId) ? "Driver → Passenger" : "Passenger → Driver";
}

export function tripLabel(r: Rating) {
  const ride = r.bookingId?.rideId;
  if (!ride) return "—";
  return `${ride.from.name} → ${ride.to.name}`;
}

/** All trip feedback that passengers and drivers have left for each other. */
export default function Reviews({ route }: { route: Route }) {
  const filter = (route.query.get("filter") as Filter) || "all";
  const params =
    filter === "low" ? { stars: "low" } : filter === "comments" ? { withComment: "true" } : {};
  const { data, loading, error, page, setPage } = usePaginated<Rating>("/admin/ratings", params);

  return (
    <>
      <PageHeader
        title="Ratings & reviews"
        subtitle="Trip khatam hone ke baad passenger aur driver ek doosre ko jo rating aur feedback dete hain."
      />
      <Tabs
        value={filter}
        onChange={(f) => navigate(f === "all" ? "/reviews" : `/reviews?filter=${f}`)}
        options={[
          { value: "all", label: "Sab reviews" },
          { value: "low", label: "Low rating (1–2★)" },
          { value: "comments", label: "Feedback ke saath" },
        ]}
      />
      <ListState loading={loading && !data} error={error} empty={!!data && data.items.length === 0} />
      {data && data.items.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Kisne diya</th>
                <th>Kisko mila</th>
                <th>Rating</th>
                <th>Feedback</th>
                <th>Trip</th>
                <th>Kab</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r._id} className={r.stars <= 2 ? "row-alert" : undefined}>
                  <td>
                    <PersonLink p={r.fromUser} />
                    <span className="muted small block">{reviewDirection(r)}</span>
                  </td>
                  <td>
                    <PersonLink p={r.toUser} />
                  </td>
                  <td className="nowrap">
                    <Stars value={r.stars} />
                  </td>
                  <td className="review-comment">{r.comment?.trim() || <span className="muted">—</span>}</td>
                  <td className="route">
                    {tripLabel(r)}
                    {r.bookingId?.rideId && (
                      <span className="muted small block">{formatDate(r.bookingId.rideId.departureAt)}</span>
                    )}
                  </td>
                  <td className="nowrap" title={formatDateTime(r.createdAt)}>
                    {timeAgo(r.createdAt)}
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

function PersonLink({ p }: { p: Rating["fromUser"] }) {
  if (!p) return <span className="muted">Deleted user</span>;
  return (
    <button className="link-cell person-link" onClick={() => navigate(`/users/${p._id}`)}>
      <Avatar name={p.name} src={p.photo} size="sm" />
      <strong>{p.name}</strong>
    </button>
  );
}
