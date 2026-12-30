"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDocFromServer } from "firebase/firestore";
import { auth, db } from "../../lib/firebase";

import EquipmentCatalogue from "./EquipmentCatalogue";
import MyReservations from "./MyReservations";
import AdminReservations from "./AdminReservations";
import AdminLocations from "./AdminLocations";

type Role = "admin" | "worker";

type UserProfile = {
  name: string;
  email: string;
  role: Role;
};

type RoleDashboardProps = {
  requiredRole: Role;
};

export default function RoleDashboard({
  requiredRole,
}: RoleDashboardProps) {
  const router = useRouter();

  const [profile, setProfile] = useState<UserProfile | null>(
    null
  );

  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");

  // =====================================================
  // AUTHENTICATION AND ROLE VALIDATION
  // =====================================================

  useEffect(() => {
    let active = true;
    let requestId = 0;

    const unsubscribe = onAuthStateChanged(
      auth,
      async (user) => {
        const currentRequest = ++requestId;

        if (!active) return;

        setLoading(true);
        setProfile(null);
        setError("");

        if (!user) {
          router.replace("/login");
          return;
        }

        try {
          const userRef = doc(db, "users", user.uid);

          const userSnapshot = await getDocFromServer(
            userRef
          );

          if (
            !active ||
            currentRequest !== requestId
          ) {
            return;
          }

          if (!userSnapshot.exists()) {
            setError(
              "Your user profile could not be found."
            );

            setLoading(false);
            return;
          }

          const data = userSnapshot.data();
          const role = data.role;

          if (role !== "admin" && role !== "worker") {
            setError(
              "Your account does not have a valid GreenShare role."
            );

            setLoading(false);
            return;
          }

          // Redirect users attempting to access
          // the wrong dashboard.
          if (role !== requiredRole) {
            router.replace(
              role === "admin" ? "/admin" : "/worker"
            );

            return;
          }

          setProfile({
            name: String(
              data.name ||
                data.displayName ||
                user.displayName ||
                user.email ||
                "GreenShare user"
            ),

            email: String(
              data.email || user.email || ""
            ),

            role,
          });

          setLoading(false);
        } catch (error) {
          if (
            !active ||
            currentRequest !== requestId
          ) {
            return;
          }

          console.error(
            "Unable to load user profile:",
            error
          );

          setError(
            "Unable to load your profile. Please try again."
          );

          setLoading(false);
        }
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [requiredRole, router]);

  // =====================================================
  // LOGOUT
  // =====================================================

  async function handleLogout() {
    if (loggingOut) return;

    setLoggingOut(true);
    setError("");

    try {
      await signOut(auth);

      setProfile(null);

      router.replace("/login");
    } catch (error) {
      console.error("Logout failed:", error);

      setError(
        "Unable to sign out. Please try again."
      );

      setLoggingOut(false);
    }
  }

  // =====================================================
  // LOADING SCREEN
  // =====================================================

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-green-50">
        <div className="space-y-4 text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-green-200 border-t-green-700" />

          <h1 className="text-2xl font-bold text-green-800">
            GreenShare
          </h1>

          <p className="text-gray-600">
            Loading your dashboard...
          </p>
        </div>
      </main>
    );
  }

  // =====================================================
  // ERROR SCREEN
  // =====================================================

  if (!profile) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-green-50 p-6">
        <div className="w-full max-w-md space-y-5 rounded-2xl bg-white p-8 text-center shadow-sm">
          <h1 className="text-2xl font-bold text-green-800">
            GreenShare
          </h1>

          <p role="alert" className="text-red-600">
            {error || "Unable to access your dashboard."}
          </p>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full rounded-lg bg-green-700 px-5 py-3 font-medium text-white transition-colors hover:bg-green-800 disabled:opacity-50"
          >
            {loggingOut
              ? "Signing out..."
              : "Return to login"}
          </button>
        </div>
      </main>
    );
  }

  const isAdmin = profile.role === "admin";

  // =====================================================
  // DASHBOARD
  // =====================================================

  return (
    <main className="min-h-screen bg-green-50 text-gray-900">

      {/* HEADER */}

      <header className="border-b border-green-100 bg-white shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-green-800">
              GreenShare
            </h1>

            <p className="text-sm text-gray-500">
              Equipment Sharing Platform
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="text-right">
              <p className="font-semibold text-gray-900">
                {profile.name}
              </p>

              <p className="text-sm text-gray-500">
                {profile.email}
              </p>
            </div>

            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                isAdmin
                  ? "bg-purple-100 text-purple-800"
                  : "bg-green-100 text-green-800"
              }`}
            >
              {isAdmin ? "Administrator" : "Worker"}
            </span>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="rounded-lg bg-green-700 px-5 py-3 font-medium text-white transition-colors hover:bg-green-800 disabled:opacity-50"
            >
              {loggingOut ? "Signing out..." : "Sign out"}
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}

      <div className="mx-auto max-w-7xl px-6 py-8">

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
          >
            {error}
          </div>
        )}

        {/* WELCOME SECTION */}

        <section className="rounded-2xl bg-gradient-to-r from-green-800 to-green-600 p-8 text-white shadow-sm">
          <p className="mb-2 text-sm font-medium uppercase tracking-wider text-green-200">
            {isAdmin
              ? "Administrator dashboard"
              : "Worker dashboard"}
          </p>

          <h2 className="text-3xl font-bold">
            Welcome, {profile.name}
          </h2>

          <p className="mt-3 max-w-2xl text-green-100">
            {isAdmin
              ? "Manage GreenShare reservations, equipment and library operations from your administrator dashboard."
              : "Browse available equipment, borrow items from GreenShare libraries and manage your reservations."}
          </p>
        </section>

        {/* WORKER DASHBOARD */}

        {profile.role === "worker" && (
          <>
            <EquipmentCatalogue />

            <MyReservations />
          </>
        )}

        {/* ADMINISTRATOR DASHBOARD */}

        {profile.role === "admin" && (
          <>
            <AdminReservations />

            <AdminLocations />
          </>
        )}

      </div>

      {/* FOOTER */}

      <footer className="mt-12 border-t border-green-100 bg-white">
        <div className="mx-auto max-w-7xl px-6 py-6 text-center text-sm text-gray-500">
          GreenShare — Equipment Sharing Platform
        </div>
      </footer>
    </main>
  );
}