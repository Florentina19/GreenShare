"use client";

import { useEffect, useState } from "react";
import {
  collection,
  query,
  where,
  onSnapshot,
  Timestamp,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "../../lib/firebase";

type Reservation = {
  id: string;
  equipmentName: string;
  locationId: string;
  date: string;
  quantity: number;
  status: string;
  createdAt: number;
};

export default function MyReservations() {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [locations, setLocations] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let stopReservations = () => {};
    let stopLocations = () => {};

    const stopAuth = onAuthStateChanged(auth, (user) => {
      stopReservations();
      stopLocations();

      setReservations([]);
      setLocations({});
      setError("");
      setLoading(Boolean(user));

      if (!user) return;

      const reservationQuery = query(
        collection(db, "reservations"),
        where("workerId", "==", user.uid)
      );

      stopReservations = onSnapshot(
        reservationQuery,
        (snapshot) => {
          const items = snapshot.docs.map((item) => {
            const data = item.data();

            return {
              id: item.id,
              equipmentName: String(data.equipmentName ?? ""),
              locationId: String(data.locationId ?? ""),
              date: String(data.date ?? ""),
              quantity: Number(data.quantity ?? 0),
              status: String(data.status ?? ""),
              createdAt:
                data.createdAt instanceof Timestamp
                  ? data.createdAt.toMillis()
                  : 0,
            };
          });

          items.sort((a, b) => b.createdAt - a.createdAt);

          setReservations(items);
          setLoading(false);
        },
        () => {
          setReservations([]);
          setError("Unable to load your reservations.");
          setLoading(false);
        }
      );

      stopLocations = onSnapshot(
        collection(db, "locations"),
        (snapshot) => {
          const names: Record<string, string> = {};

          snapshot.docs.forEach((item) => {
            names[item.id] = String(item.data().name ?? "");
          });

          setLocations(names);
        },
        () => setLocations({})
      );
    });

    return () => {
      stopAuth();
      stopReservations();
      stopLocations();
    };
  }, []);

  return (
    <section className="mt-10 space-y-4">
      <h2 className="text-2xl font-bold">My Reservations</h2>

      {loading && <p>Loading your reservations...</p>}

      {error && <p role="alert" className="text-red-600">{error}</p>}

      {!loading && !error && reservations.length === 0 && (
        <div className="bg-white rounded-xl p-6 text-gray-600">
          You have no reservations yet.
        </div>
      )}

      {!loading && !error && reservations.map((reservation) => (
        <details
          key={reservation.id}
          className="bg-white rounded-xl shadow-sm p-5"
        >
          <summary className="cursor-pointer font-semibold">
            {reservation.equipmentName} — {reservation.date}
          </summary>

          <div className="space-y-3 mt-4 border-t pt-4">
            <p>
              <strong>Library:</strong>{" "}
              {locations[reservation.locationId] ??
                reservation.locationId}
            </p>

            <p>
              <strong>Borrowing date:</strong> {reservation.date}
            </p>

            <p>
              <strong>Quantity:</strong> {reservation.quantity}
            </p>

            <p>
              <strong>Status:</strong>{" "}
              <span className="capitalize text-green-700">
                {reservation.status}
              </span>
            </p>

            {reservation.createdAt > 0 && (
              <p>
                <strong>Booked on:</strong>{" "}
                {new Date(reservation.createdAt).toLocaleString("en-GB")}
              </p>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}