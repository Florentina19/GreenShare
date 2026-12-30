"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "../../lib/firebase";
import {
  cancelReservation,
  updateReservation,
} from "../actions/reservations";

const allowedDates = [
  "2027-02-01",
  "2027-02-02",
  "2027-02-03",
];

type Reservation = {
  id: string;
  workerId: string;
  equipmentName: string;
  locationId: string;
  date: string;
  quantity: number;
  status: string;
};

export default function AdminReservations() {
  const [reservations, setReservations] = useState<
    Reservation[]
  >([]);

  const [workers, setWorkers] = useState<
    Record<string, string>
  >({});

  const [locations, setLocations] = useState<
    Record<string, string>
  >({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [editing, setEditing] = useState<Reservation | null>(
    null
  );

  const [editDate, setEditDate] = useState("");
  const [editQuantity, setEditQuantity] = useState("1");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let unsubscribers: (() => void)[] = [];

    const stopAuth = onAuthStateChanged(auth, (user) => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      unsubscribers = [];

      setReservations([]);
      setWorkers({});
      setLocations({});
      setEditing(null);
      setError("");
      setMessage("");
      setLoading(Boolean(user));

      if (!user) return;

      unsubscribers.push(
        onSnapshot(
          collection(db, "reservations"),
          (snapshot) => {
            const items = snapshot.docs.map((doc) => {
              const data = doc.data();

              return {
                id: doc.id,
                workerId: String(data.workerId ?? ""),
                equipmentName: String(
                  data.equipmentName ?? ""
                ),
                locationId: String(data.locationId ?? ""),
                date: String(data.date ?? ""),
                quantity: Number(data.quantity ?? 0),
                status: String(data.status ?? ""),
              };
            });

            items.sort((a, b) =>
              a.date.localeCompare(b.date)
            );

            setReservations(items);
            setLoading(false);
          },
          () => {
            setReservations([]);
            setError("Unable to load reservations.");
            setLoading(false);
          }
        )
      );

      unsubscribers.push(
        onSnapshot(
          collection(db, "users"),
          (snapshot) => {
            const names: Record<string, string> = {};

            snapshot.docs.forEach((doc) => {
              const data = doc.data();

              names[doc.id] = String(
                data.name ||
                  data.displayName ||
                  data.email ||
                  doc.id
              );
            });

            setWorkers(names);
          },
          () => {
            setWorkers({});
            setError("Unable to load worker profiles.");
          }
        )
      );

      unsubscribers.push(
        onSnapshot(
          collection(db, "locations"),
          (snapshot) => {
            const names: Record<string, string> = {};

            snapshot.docs.forEach((doc) => {
              names[doc.id] = String(
                doc.data().name ?? doc.id
              );
            });

            setLocations(names);
          },
          () => {
            setLocations({});
            setError("Unable to load library locations.");
          }
        )
      );
    });

    return () => {
      stopAuth();
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  function formatDate(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString(
      "en-GB",
      {
        day: "numeric",
        month: "short",
        year: "numeric",
      }
    );
  }

  function startEditing(reservation: Reservation) {
    setError("");
    setMessage("");
    setEditing(reservation);
    setEditDate(reservation.date);
    setEditQuantity(String(reservation.quantity));
  }

  async function saveChanges() {
    if (!editing || busy) return;

    setError("");
    setMessage("");

    const quantity = Number(editQuantity);

    if (
      !allowedDates.includes(editDate) ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1
    ) {
      setError("Please enter a valid date and quantity.");
      return;
    }

    setBusy(true);

    try {
      const user = auth.currentUser;

      if (!user) {
        setError("Please sign in again.");
        return;
      }

      const token = await user.getIdToken();

      const result = await updateReservation(
        token,
        editing.id,
        editDate,
        quantity
      );

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setReservations((previous) =>
        previous
            .filter(
            (reservation) =>
                reservation.id !== editing.id &&
                reservation.id !== result.reservationId
            )
            .concat({
            ...editing,
            id: result.reservationId,
            date: editDate,
            quantity: quantity,
            })
            .sort((a, b) => a.date.localeCompare(b.date))
        );

        setEditing(null);
        setMessage("Reservation updated successfully.");
    } catch {
      setError("Unable to update the reservation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(reservation: Reservation) {
    if (busy) return;

    if (
      !window.confirm(
        `Cancel the reservation for ${reservation.equipmentName}? ` +
          `The equipment quantity will be restored.`
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const user = auth.currentUser;

      if (!user) {
        setError("Please sign in again.");
        return;
      }

      const token = await user.getIdToken();

      const result = await cancelReservation(
        token,
        reservation.id
      );

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setMessage("Reservation cancelled successfully.");
    } catch {
      setError("Unable to cancel the reservation.");
    } finally {
      setBusy(false);
    }
  }

  const activeCount = reservations.filter(
    (r) => r.status === "active"
  ).length;

  const cancelledCount = reservations.filter(
    (r) => r.status === "cancelled"
  ).length;

  const filtered = reservations.filter((r) => {
    const term = search.trim().toLowerCase();

    const matchesSearch =
      !term ||
      r.equipmentName.toLowerCase().includes(term) ||
      (workers[r.workerId] ?? r.workerId)
        .toLowerCase()
        .includes(term) ||
      (locations[r.locationId] ?? r.locationId)
        .toLowerCase()
        .includes(term);

    return (
      matchesSearch &&
      (!locationFilter ||
        r.locationId === locationFilter) &&
      (!dateFilter || r.date === dateFilter) &&
      (!statusFilter || r.status === statusFilter)
    );
  });

  const inputClass =
    "w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-gray-900";

  return (
    <section className="mt-10 space-y-6 text-gray-900">
      <div>
        <h2 className="text-2xl font-bold">
          Reservation Management
        </h2>

        <p className="mt-1 text-gray-600">
          View and manage reservations across all workers
          and library locations.
        </p>
      </div>

      {/* STATISTICS */}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          {
            label: "Total reservations",
            value: reservations.length,
            color: "text-gray-900",
          },
          {
            label: "Active reservations",
            value: activeCount,
            color: "text-green-700",
          },
          {
            label: "Cancelled reservations",
            value: cancelledCount,
            color: "text-red-700",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl bg-white p-5 shadow-sm"
          >
            <p className="text-sm text-gray-500">
              {stat.label}
            </p>

            <p
              className={`mt-2 text-3xl font-bold ${stat.color}`}
            >
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
        >
          {error}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-800"
        >
          {message}
        </div>
      )}

      {/* SEARCH AND FILTERS */}

      <div className="space-y-4 rounded-xl bg-white p-5 shadow-sm">
        <h3 className="text-lg font-semibold">
          All worker reservations
        </h3>

        <input
          type="search"
          aria-label="Search reservations"
          placeholder="Search workers, equipment or libraries..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={inputClass}
        />

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <select
            aria-label="Filter by library"
            value={locationFilter}
            onChange={(e) =>
              setLocationFilter(e.target.value)
            }
            className={inputClass}
          >
            <option value="">All libraries</option>

            {Object.entries(locations).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by borrowing date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className={inputClass}
          >
            <option value="">All dates</option>

            {allowedDates.map((date) => (
              <option key={date} value={date}>
                {formatDate(date)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value)
            }
            className={inputClass}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">
            Showing {filtered.length} of{" "}
            {reservations.length} reservations
          </p>

          <button
            type="button"
            onClick={() => {
              setSearch("");
              setLocationFilter("");
              setDateFilter("");
              setStatusFilter("");
            }}
            className="text-sm font-medium text-green-700 hover:underline"
          >
            Clear filters
          </button>
        </div>

        {/* RESERVATIONS TABLE */}

        {loading ? (
          <p className="py-8 text-center text-gray-500">
            Loading reservations...
          </p>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-gray-500">
            No matching reservations found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  {[
                    "Worker",
                    "Equipment",
                    "Library",
                    "Date",
                    "Quantity",
                    "Status",
                    "Actions",
                  ].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className="whitespace-nowrap p-3"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filtered.map((r) => (
                  <tr
                    key={r.id}
                    className="hover:bg-gray-50"
                  >
                    <td className="p-3">
                      {workers[r.workerId] ?? r.workerId}
                    </td>

                    <td className="p-3 font-medium">
                      {r.equipmentName}
                    </td>

                    <td className="p-3">
                      {locations[r.locationId] ??
                        r.locationId}
                    </td>

                    <td className="whitespace-nowrap p-3">
                      {formatDate(r.date)}
                    </td>

                    <td className="p-3">{r.quantity}</td>

                    <td className="p-3">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${
                          r.status === "active"
                            ? "bg-green-100 text-green-800"
                            : "bg-gray-200 text-gray-700"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>

                    <td className="p-3">
                      {r.status === "active" ? (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy || editing !== null}
                            onClick={() => startEditing(r)}
                            className="rounded-lg bg-green-700 px-3 py-2 text-white hover:bg-green-800 disabled:opacity-50"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            disabled={busy || editing !== null}
                            onClick={() => handleCancel(r)}
                            className="rounded-lg bg-red-600 px-3 py-2 text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <span className="text-gray-400">
                          No actions
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* EDIT RESERVATION DIALOG */}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-reservation-title"
            onSubmit={(e) => {
              e.preventDefault();
              void saveChanges();
            }}
            className="w-full max-w-md space-y-5 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3
              id="edit-reservation-title"
              className="text-xl font-bold"
            >
              Edit reservation
            </h3>

            <div className="rounded-lg bg-green-50 p-4">
              <p className="font-semibold">
                {editing.equipmentName}
              </p>

              <p className="text-sm text-gray-600">
                Worker:{" "}
                {workers[editing.workerId] ??
                  editing.workerId}
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="admin-edit-date"
                className="block font-medium"
              >
                Borrowing date
              </label>

              <select
                id="admin-edit-date"
                value={editDate}
                disabled={busy}
                onChange={(e) => setEditDate(e.target.value)}
                className={inputClass}
              >
                {allowedDates.map((date) => (
                  <option key={date} value={date}>
                    {formatDate(date)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="admin-edit-quantity"
                className="block font-medium"
              >
                Quantity
              </label>

              <input
                id="admin-edit-quantity"
                type="number"
                min="1"
                step="1"
                required
                disabled={busy}
                value={editQuantity}
                onChange={(e) =>
                  setEditQuantity(e.target.value)
                }
                className={inputClass}
              />
            </div>

            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}

            <div className="flex gap-3">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-lg bg-green-700 px-4 py-3 font-medium text-white hover:bg-green-800 disabled:opacity-50"
              >
                {busy ? "Saving..." : "Save changes"}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing(null);
                  setError("");
                }}
                className="rounded-lg border border-gray-300 px-4 py-3 font-medium"
              >
                Discard
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}