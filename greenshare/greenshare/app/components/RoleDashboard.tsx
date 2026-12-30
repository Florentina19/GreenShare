"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDocFromServer } from "firebase/firestore";
import { auth, db } from "../../lib/firebase";
import EquipmentCatalogue from "./EquipmentCatalogue";
import MyReservations from "./MyReservations";

type Role = "admin" | "worker";

export default function RoleDashboard({
  requiredRole,
}: {
  requiredRole: Role;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let request = 0;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      const current = ++request;

      setLoading(true);
      setName("");
      setError("");

      if (!user) {
        router.replace("/login");
        return;
      }

      try {
        const snapshot = await getDocFromServer(
          doc(db, "users", user.uid)
        );

        if (!active || current !== request) return;

        const profile = snapshot.data();

        if (
          profile?.role !== "admin" &&
          profile?.role !== "worker"
        ) {
          setError("No valid GreenShare profile found.");
          setLoading(false);
          return;
        }

        if (profile.role !== requiredRole) {
          router.replace(
            profile.role === "admin" ? "/admin" : "/worker"
          );
          return;
        }

        setName(profile.displayName || user.email || "User");
        setLoading(false);
      } catch {
        if (!active || current !== request) return;

        setError("Unable to verify your account.");
        setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [requiredRole, router]);

  async function handleLogout() {
    try {
      await signOut(auth);
      router.replace("/login");
    } catch {
      setError("Unable to sign out. Please try again.");
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-green-50 text-gray-900">
        Verifying your account...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-green-50 text-gray-900">
      <header className="bg-green-800 text-white p-5 flex items-center justify-between">
        <h1 className="text-2xl font-bold">GreenShare</h1>

        <button
          onClick={handleLogout}
          className="bg-white text-green-800 px-4 py-2 rounded-lg"
        >
          Sign out
        </button>
      </header>

      <section className="max-w-6xl mx-auto p-8">
        {error && <p role="alert">{error}</p>}

        {name && (
          <>
            <h2 className="text-3xl font-bold mb-3">
              {requiredRole === "admin"
                ? "Administrator Dashboard"
                : "Worker Dashboard"}
            </h2>

            <p>Welcome, {name}!</p>
            {requiredRole === "worker" && (
                <>
                    <EquipmentCatalogue />
                    <MyReservations />
                </>
            )}
          </>
        )}
      </section>
    </main>
  );
}