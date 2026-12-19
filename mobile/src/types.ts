export type VehicleType = "CAR" | "BIKE";

export type KycDocType = "aadhaar" | "driving_license" | "passport" | "voter_id";
export type KycStatus = "unsubmitted" | "pending" | "verified" | "rejected";

export interface Kyc {
  docType?: KycDocType;
  docNumber?: string;
  docPhoto?: string;
  docPhotoBack?: string;
  status: KycStatus;
  rejectionReason?: string;
  submittedAt?: string;
  selfie?: string;
  verifiedVia?: "manual" | "digilocker" | "cashfree_dl";
  verifiedName?: string;
  autoAttempts?: number;
}

export interface DrivingLicence {
  number?: string;
  photo?: string;
  photoBack?: string;
  status: KycStatus;
  rejectionReason?: string;
}

export interface User {
  _id: string;
  phone?: string;
  email?: string;
  name: string;
  photo?: string | null;
  bio?: string | null;
  gender?: "male" | "female" | "other";
  isVerified: boolean;
  kyc?: Kyc;
  drivingLicence?: DrivingLicence;
  banned?: boolean;
  isAdmin?: boolean;
  avgRating: number;
  ratingCount: number;
  role: "passenger" | "driver";
  blocked?: string[];
}

export interface Vehicle {
  _id: string;
  userId: string;
  type: VehicleType;
  make: string;
  model: string;
  color?: string;
  plateNo: string;
  seats: number;
  photo?: string | null;
  verified: boolean;
  rcPhoto?: string;
  insurancePhoto?: string;
  plateSelfie?: string;
  docsStatus?: KycStatus;
  rejectionReason?: string;
}

// Mongo GeoJSON point: coordinates are [lng, lat], not [lat, lng].
export interface GeoPlace {
  name: string;
  loc: { type: "Point"; coordinates: [number, number] };
}

// A meeting point the driver set on the map. offsetMin is minutes after the
// ride's departureAt; fare is present only on GET /rides/:id.
export interface PickupPoint {
  _id: string;
  name: string;
  note?: string;
  loc: { type: "Point"; coordinates: [number, number] };
  offsetMin: number;
  fare?: number;
}

// Who cancelled a ride or booking and why (backend models/cancellation.js).
export interface Cancellation {
  by?: "passenger" | "driver" | "admin" | "system";
  reasonCode?: string;
  reasonLabel?: string;
  note?: string;
  late?: boolean;
  rideCancelled?: boolean; // the booking closed because the whole ride was cancelled
  at?: string;
}

export type RideStatus = "active" | "full" | "started" | "completed" | "cancelled" | "expired";
export type ApprovalMode = "auto" | "manual";

export interface Ride {
  _id: string;
  driverId: string | User;
  vehicleId: string | Vehicle;
  from: GeoPlace;
  to: GeoPlace;
  routePolyline?: string | null;
  distanceKm?: number; // road length when published
  pickupPoints?: PickupPoint[];
  stops?: RideStops; // only on GET /rides/:id
  waitMin?: number; // how long the driver waits at a pickup point
  departureAt: string;
  seatsTotal: number;
  seatsLeft: number;
  pricePerSeat: number;
  approval: ApprovalMode;
  status: RideStatus;
  cancellation?: Cancellation;
  // present only on /rides/search results
  passengerFare?: number;
  // rideKm: how far they ride from that stop (newer servers).
  nearestPickup?: { _id: string | null; name: string; offsetMin: number; distanceM: number; fare: number | null; rideKm?: number | null };
  segmentKm?: number;
  totalKm?: number;
  // The driver's stop they get off at, when they searched a town the road
  // passes outside of (search by city).
  dropStop?: string | null;
  // Set on a ride that only comes close (search with nearby=1): where to meet
  // it and where it leaves the passenger, with straight-line km from the
  // places they searched.
  nearby?: { pickupName: string; pickupKm: number; dropName: string | null; dropKm: number; dropLat: number; dropLng: number };
  bookings?: Booking[]; // present only on /rides/mine
}

// A finished ride's details, used to publish the same ride again on new
// date(s). Coordinates are plain lat/lng here.
export interface RideTemplate {
  vehicleId?: string;
  from: { name: string; lat: number; lng: number };
  to: { name: string; lat: number; lng: number };
  hour: number;
  minute: number;
  seatsTotal: number;
  pricePerSeat: number;
  approval: ApprovalMode;
  pickupPoints: { name: string; note?: string; lat: number; lng: number; offsetMin: number }[];
  waitMin?: number;
  // The road length of the ride being repeated: picks the same road again
  // among Google's alternatives.
  distanceKm?: number;
}

export function rideTemplate(ride: Ride): RideTemplate {
  const at = new Date(ride.departureAt);
  const place = (p: GeoPlace) => ({ name: p.name, lat: p.loc.coordinates[1], lng: p.loc.coordinates[0] });
  const vehicle = ride.vehicleId as string | Vehicle | undefined;
  return {
    vehicleId: typeof vehicle === "string" ? vehicle : vehicle?._id,
    from: place(ride.from),
    to: place(ride.to),
    hour: at.getHours(),
    minute: at.getMinutes(),
    seatsTotal: ride.seatsTotal,
    pricePerSeat: ride.pricePerSeat,
    approval: ride.approval,
    pickupPoints: (ride.pickupPoints ?? []).map((p) => ({
      name: p.name,
      ...(p.note ? { note: p.note } : {}),
      lat: p.loc.coordinates[1],
      lng: p.loc.coordinates[0],
      offsetMin: p.offsetMin,
    })),
    waitMin: ride.waitMin,
    distanceKm: ride.distanceKm,
  };
}

export type BookingStatus = "pending" | "confirmed" | "rejected" | "cancelled" | "completed";

// Where a passenger can get on and off a ride, and the seat fare between
// each pair (GET /rides/:id). Pickup keys: pin id or "start"; drop keys: pin
// id, "end" or "search" (the place they searched for).
export interface RideStop {
  key: string;
  kind?: "point" | "search" | "end";
  _id?: string;
  name: string;
  note?: string;
  offsetMin?: number;
  lat: number;
  lng: number;
  alongKm?: number;
}

export interface RideStops {
  pickups: RideStop[];
  drops: RideStop[];
  fares: Record<string, Record<string, number>>;
  totalKm?: number;
  searchKey?: string | null;
}

export interface Booking {
  _id: string;
  rideId: string | Ride;
  passengerId: string | User;
  driverId: string | User;
  seats: number;
  amount: number;
  status: BookingStatus;
  pickup?: GeoPlace;
  pickupPointId?: string;
  drop?: GeoPlace;
  dropPointId?: string;
  cancellation?: Cancellation;
  // Completed bookings only: whether the viewer has already left a rating.
  ratedByMe?: boolean;
}

export interface Message {
  _id: string;
  bookingId: string;
  from: string;
  to: string;
  text: string;
  createdAt: string;
}

export type ReportStatus = "open" | "reviewing" | "resolved" | "dismissed";

export interface Report {
  _id: string;
  reporterId: string | User;
  reportedId: string | User;
  bookingId?: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
}

export interface Payout {
  _id: string;
  driverId: string | User;
  amount: number;
  period: string;
  status: "pending" | "paid";
  upiId: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export function placeLat(place: GeoPlace): number {
  return place.loc.coordinates[1];
}

export function placeLng(place: GeoPlace): number {
  return place.loc.coordinates[0];
}

// Another user's public profile (GET /users/:id/profile).
export interface PublicReview {
  _id: string;
  stars: number;
  comment: string | null;
  createdAt: string;
  reviewerName: string;
  reviewerRole: "driver" | "passenger";
}

export interface PublicProfile {
  _id: string;
  name: string;
  photo: string | null;
  bio: string | null;
  memberSince: string;
  verified: { kyc: boolean; drivingLicence: boolean };
  avgRating: number;
  ratingCount: number;
  ridesDriven: number;
  tripsTaken: number;
  breakdown: Record<number, number>;
  reviews: PublicReview[];
}
