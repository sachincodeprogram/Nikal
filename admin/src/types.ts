export type ReviewStatus = "unsubmitted" | "pending" | "verified" | "rejected";

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface Person {
  _id: string;
  name: string;
  phone?: string;
  email?: string;
}

export interface User extends Person {
  photo?: string;
  isVerified: boolean;
  isAdmin?: boolean;
  banned?: boolean;
  banReason?: string;
  bannedAt?: string;
  // Populated (admin who blocked) on the user detail endpoint, an id elsewhere.
  bannedBy?: Person | string | null;
  role: "passenger" | "driver";
  avgRating: number;
  ratingCount: number;
  createdAt: string;
  gender?: "male" | "female" | "other";
  bio?: string;
  lastLoginAt?: string;
  lastActiveAt?: string;
  device?: { platform?: string; osVersion?: string; model?: string; appVersion?: string; appBuild?: string };
  // Users list only: rides published and bookings made.
  activity?: { rides: number; bookings: number };
  kyc?: {
    docType?: "aadhaar" | "driving_license" | "passport" | "voter_id";
    docNumber?: string;
    docPhoto?: string;
    docPhotoBack?: string;
    selfie?: string;
    status: ReviewStatus;
    rejectionReason?: string;
    submittedAt?: string;
    verifiedVia?: "manual" | "digilocker" | "cashfree_dl";
    verifiedName?: string;
    reviewedAt?: string;
  };
  drivingLicence?: {
    number?: string;
    photo?: string;
    photoBack?: string;
    status: ReviewStatus;
    rejectionReason?: string;
    submittedAt?: string;
    reviewedAt?: string;
  };
}

export interface Vehicle {
  _id: string;
  userId: Person | null;
  type: "CAR" | "BIKE";
  make: string;
  model: string;
  color?: string;
  plateNo: string;
  seats: number;
  photo?: string;
  rcPhoto?: string;
  insurancePhoto?: string;
  plateSelfie?: string;
  verified: boolean;
  docsStatus?: ReviewStatus;
  rejectionReason?: string;
  createdAt: string;
}

export interface UserDetail {
  user: User;
  vehicles: Omit<Vehicle, "userId">[];
  stats: {
    ridesPublished: number;
    bookingsAsPassenger: number;
    reportsAgainst: number;
    ratingsGiven: number;
    tripsAsPassenger: number;
    tripsAsDriver: number;
    cancellations: number;
    spent: number;
    earned: number;
    passengersCarried: number;
    lastBookingAt: string | null;
    lastRideAt: string | null;
  };
  reviewsReceived: Rating[];
  reviewsGiven: Rating[];
}

// Trip feedback: one person rating the other after a completed trip.
export interface Rating {
  _id: string;
  fromUser: (Person & { photo?: string }) | null;
  toUser: (Person & { photo?: string }) | null;
  bookingId: {
    _id: string;
    passengerId: string;
    driverId: string;
    rideId: { from: Place; to: Place; departureAt: string } | null;
  } | null;
  stars: number;
  comment?: string;
  createdAt: string;
}

export interface Place {
  name: string;
}

export interface Cancellation {
  by?: "passenger" | "driver" | "admin" | "system";
  reasonLabel?: string;
  note?: string;
  late?: boolean;
  rideCancelled?: boolean;
  at?: string;
}

export interface Ride {
  _id: string;
  driverId: Person | null;
  vehicleId: { make: string; model: string; plateNo: string; type: string; color?: string } | null;
  from: Place;
  to: Place;
  departureAt: string;
  seatsTotal: number;
  seatsLeft: number;
  pricePerSeat: number;
  status: "active" | "full" | "started" | "completed" | "cancelled" | "expired";
  cancellation?: Cancellation;
  createdAt: string;
}

export interface Booking {
  _id: string;
  rideId: { from: Place; to: Place; departureAt: string; status: string } | null;
  passengerId: Person | null;
  driverId: Person | null;
  seats: number;
  amount: number;
  serviceFee?: number;
  pickup?: { name?: string };
  drop?: { name?: string };
  status: "pending" | "confirmed" | "rejected" | "cancelled" | "completed";
  cancellation?: Cancellation;
  respondedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Report {
  _id: string;
  reporterId: Person | null;
  reportedId: Person | null;
  reason: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  createdAt: string;
}

export interface Payout {
  _id: string;
  driverId: Person | null;
  amount: number;
  period: string;
  upiId: string;
  status: "pending" | "paid";
  createdAt: string;
}

export interface Stats {
  users: number;
  verifiedUsers: number;
  kycPending: number;
  licencesPending: number;
  vehiclesPending: number;
  activeRides: number;
  completedRides: number;
  bookings: number;
  openReports: number;
  pendingPayouts: { count: number; amount: number };
  gmv: number;
  serviceFees: number;
  signupsByDay: { day: string; count: number }[];
  kycComplete: number;
  phoneUnverified: number;
  ratings: { count: number; avg: number | null; low: number };
  activeToday: number;
  activeWeek: number;
  recentUsers: User[];
}

/* ---------- Pricing ---------- */

export interface PricingSettings {
  ratePerKm: number;
  rangePct: number;
  minFare: number;
  maxRatePerKm: number;
}

export interface PriceSuggestion {
  distanceKm: number;
  recommended: number;
  min: number;
  max: number;
  cap: number | null;
}

export type PriceState = "good" | "high" | "low" | "over_cap";

export interface PriceVerdict extends PriceSuggestion {
  perKm: number | null;
  state: PriceState;
}

export interface PricingInfo {
  settings: PricingSettings;
  defaults: PricingSettings;
  limits: Record<keyof PricingSettings, [number, number, boolean]>;
  updatedAt: string | null;
  updatedBy: string | null;
  examples: PriceSuggestion[];
  summary: { openRides: number; avgPerKm: number | null; good: number; high: number; low: number; overCap: number };
}

export interface RidePrice {
  _id: string;
  from: Place;
  to: Place;
  departureAt: string;
  status: string;
  pricePerSeat: number;
  seatsTotal: number;
  seatsLeft: number;
  distanceKm: number;
  driverId: Person | null;
  priceEdits?: { from: number; to: number; note?: string; at: string }[];
  verdict: PriceVerdict;
}
