import { useNavigation } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import React from "react";
import { ActivityIndicator, TouchableOpacity, View } from "react-native";
import { ChevronLeftIcon } from "../components/icons";
import { useAuth } from "../context/AuthContext";
import AdminBookingsScreen from "../screens/AdminBookingsScreen";
import AdminDashboardScreen from "../screens/AdminDashboardScreen";
import AdminDriverDocsScreen from "../screens/AdminDriverDocsScreen";
import AdminPayoutsScreen from "../screens/AdminPayoutsScreen";
import AdminReportsScreen from "../screens/AdminReportsScreen";
import AdminRidesScreen from "../screens/AdminRidesScreen";
import AdminUsersScreen from "../screens/AdminUsersScreen";
import ChatScreen from "../screens/ChatScreen";
import DriverRidesScreen from "../screens/DriverRidesScreen";
import HomeScreen from "../screens/HomeScreen";
import KycScreen from "../screens/KycScreen";
import LoginScreen from "../screens/LoginScreen";
import MyBookingsScreen from "../screens/MyBookingsScreen";
import ProfileScreen from "../screens/ProfileScreen";
import PublishRideScreen from "../screens/PublishRideScreen";
import RateTripScreen from "../screens/RateTripScreen";
import UserProfileScreen from "../screens/UserProfileScreen";
import LiveTripScreen from "../screens/LiveTripScreen";
import RideDetailScreen from "../screens/RideDetailScreen";
import RideResultsScreen from "../screens/RideResultsScreen";
import SearchScreen from "../screens/SearchScreen";
import { colors, fonts } from "../theme";
import { Ride, RideTemplate } from "../types";
import type { KycMode } from "../utils/verification";

// Where the passenger searched to: offered as a place to get off.
export type SearchPlace = { name: string; lat: number; lng: number };

// Where the KYC screen leads once the member is verified.
export type KycNext = "Search" | "PublishRide";

export type RootStackParamList = {
  Login: undefined;
  Home: undefined;
  Search: undefined;
  RideResults: { rides: Ride[]; dropTo?: SearchPlace; query?: Record<string, string | number> };
  RideDetail: { rideId: string; preferPickupId?: string | null; dropTo?: SearchPlace };
  PublishRide: { repeat?: RideTemplate } | undefined;
  MyBookings: undefined;
  DriverRides: undefined;
  RateTrip: { bookingId: string; rateeName?: string };
  Profile: undefined;
  Kyc: { mode?: KycMode; next?: KycNext } | undefined;
  UserProfile: { userId: string; name?: string };
  Chat: { bookingId: string; otherUserName?: string };
  LiveTrip: { rideId: string };
  AdminDashboard: undefined;
  AdminUsers: { tab?: "pending" | "verified" | "rejected" | "banned" | "all" } | undefined;
  AdminDriverDocs: undefined;
  AdminRides: undefined;
  AdminBookings: undefined;
  AdminReports: undefined;
  AdminPayouts: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

function BackButton() {
  const navigation = useNavigation();
  return (
    <TouchableOpacity
      onPress={() => navigation.goBack()}
      style={{
        width: 36,
        height: 36,
        borderRadius: 11,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <ChevronLeftIcon size={19} color={colors.ink900} />
    </TouchableOpacity>
  );
}

export default function RootNavigator() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { fontFamily: fonts.extrabold, fontSize: 19, color: colors.ink900 },
        headerTitleAlign: "left",
        headerLeft: ({ canGoBack }) => (canGoBack ? <BackButton /> : null),
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      {!user ? (
        <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
      ) : (
        <>
          <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
          <Stack.Screen name="Search" component={SearchScreen} options={{ title: "Find a Ride" }} />
          <Stack.Screen name="RideResults" component={RideResultsScreen} options={{ title: "Available Rides" }} />
          <Stack.Screen name="RideDetail" component={RideDetailScreen} options={{ title: "Ride Details" }} />
          <Stack.Screen name="PublishRide" component={PublishRideScreen} options={{ title: "Publish a Ride" }} />
          <Stack.Screen name="MyBookings" component={MyBookingsScreen} options={{ title: "My Bookings" }} />
          <Stack.Screen name="DriverRides" component={DriverRidesScreen} options={{ title: "My Published Rides" }} />
          <Stack.Screen name="RateTrip" component={RateTripScreen} options={{ title: "Rating do" }} />
          <Stack.Screen name="LiveTrip" component={LiveTripScreen} options={{ title: "Live Trip" }} />
          <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: "Profile" }} />
          <Stack.Screen name="Kyc" component={KycScreen} options={{ title: "KYC Verification" }} />
          <Stack.Screen name="UserProfile" component={UserProfileScreen} options={{ title: "Profile" }} />
          <Stack.Screen
            name="Chat"
            component={ChatScreen}
            options={({ route }) => ({ title: route.params.otherUserName ?? "Chat" })}
          />
          <Stack.Screen name="AdminDashboard" component={AdminDashboardScreen} options={{ title: "Admin" }} />
          <Stack.Screen name="AdminUsers" component={AdminUsersScreen} options={{ title: "Users" }} />
          <Stack.Screen name="AdminDriverDocs" component={AdminDriverDocsScreen} options={{ title: "Driver Documents" }} />
          <Stack.Screen name="AdminRides" component={AdminRidesScreen} options={{ title: "Rides" }} />
          <Stack.Screen name="AdminBookings" component={AdminBookingsScreen} options={{ title: "Bookings" }} />
          <Stack.Screen name="AdminReports" component={AdminReportsScreen} options={{ title: "Reports" }} />
          <Stack.Screen name="AdminPayouts" component={AdminPayoutsScreen} options={{ title: "Payouts" }} />
        </>
      )}
    </Stack.Navigator>
  );
}
