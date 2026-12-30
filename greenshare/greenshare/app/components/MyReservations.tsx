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
  equipmentName: string;
  locationId: string;
  date: string;
  quantity: number;
  status: string;
  createdAt: number;
  cancelledAt: number;
  updatedAt: number;
};

export default function MyReservations() {
  const [reservations, setReservations] = useState<
    Reservation[]
  >([]);

  const [locations, setLocations] = useState<
    Record<string, string>
  >({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [success, setSuccess] = useState("");

  const [cancellingId, setCancellingId] = useState<
    string | null
  >(null);

  const [editingId, setEditingId] = useState<
    string | null
  >(null);

  const [savingId, setSavingId] = useState<
    string | null
  >(null);

  const [editDate, setEditDate] = useState("");
  const [editQuantity, setEditQuantity] = useState("1");

  const isBusy =
    cancellingId !== null || savingId !== null;

  // =====================================================
  // REAL-TIME FIRESTORE LISTENERS
  // =====================================================

  useEffect(() => {
    let stopReservations = () => {};
    let stopLocations = () => {};

    const stopAuth = onAuthStateChanged(auth, (user) => {
      stopReservations();
      stopLocations();

      setReservations([]);
      setLocations({});
      setError("");
      setActionError("");
      setSuccess("");
      setEditingId(null);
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
              equipmentName: String(
                data.equipmentName ?? ""
              ),
              locationId: String(data.locationId ?? ""),
              date: String(data.date ?? ""),
              quantity: Number(data.quantity ?? 0),
              status: String(data.status ?? ""),

              createdAt:
                data.createdAt instanceof Timestamp
                  ? data.createdAt.toMillis()
                  : 0,

              cancelledAt:
                data.cancelledAt instanceof Timestamp
                  ? data.cancelledAt.toMillis()
                  : 0,

              updatedAt:
                data.updatedAt instanceof Timestamp
                  ? data.updatedAt.toMillis()
                  : 0,
            };
          });

          items.sort(
            (a, b) => b.createdAt - a.createdAt
          );

          setReservations(items);
          setError("");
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
            names[item.id] = String(
              item.data().name ?? ""
            );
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

  // =====================================================
  // OPEN EDITING FORM
  // =====================================================

  function startEditing(reservation: Reservation) {
    if (isBusy || reservation.status !== "active") {
      return;
    }

    setActionError("");
    setSuccess("");

    setEditingId(reservation.id);
    setEditDate(reservation.date);
    setEditQuantity(String(reservation.quantity));
  }

  function discardEditing() {
    if (isBusy) return;

    setEditingId(null);
    setEditDate("");
    setEditQuantity("1");
    setActionError("");
  }

  // =====================================================
  // SAVE RESERVATION CHANGES
  // =====================================================

  async function handleUpdate(reservation: Reservation) {
    if (isBusy || reservation.status !== "active") {
      return;
    }

    setActionError("");
    setSuccess("");

    const quantity = Number(editQuantity);

    if (!allowedDates.includes(editDate)) {
      setActionError("Please select a valid borrowing date.");
      return;
    }

    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      setActionError("Please enter a valid quantity.");
      return;
    }

    if (
      editDate === reservation.date &&
      quantity === reservation.quantity
    ) {
      setEditingId(null);
      return;
    }

    setSavingId(reservation.id);

    try {
      const user = auth.currentUser;

      if (!user) {
        setActionError("Please sign in again.");
        return;
      }

      const idToken = await user.getIdToken();

      const result = await updateReservation(
        idToken,
        reservation.id,
        editDate,
        quantity
      );

      if (!result.ok) {
        setActionError(result.message);
        return;
      }

      setReservations((previous) =>
        previous
          .filter(
            (item) =>
              item.id !== reservation.id &&
              item.id !== result.reservationId
          )
          .concat({
            ...reservation,
            id: result.reservationId,
            date: editDate,
            quantity: quantity,
            updatedAt: Date.now(),
          })
          .sort((a, b) => b.createdAt - a.createdAt)
      );

      setEditingId(null);

      setSuccess(
        "Reservation updated successfully. Equipment availability has been adjusted."
      );
    } catch {
      setActionError(
        "Unable to update your reservation. Please try again."
      );
    } finally {
      setSavingId(null);
    }
  }

  // =====================================================
  // CANCEL RESERVATION
  // =====================================================

  async function handleCancellation(
    reservation: Reservation
  ) {
    if (isBusy || reservation.status !== "active") {
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to cancel your reservation for ` +
        `${reservation.equipmentName} on ${reservation.date}?\n\n` +
        `The reserved equipment will become available to other workers.`
    );

    if (!confirmed) return;

    setActionError("");
    setSuccess("");
    setEditingId(null);
    setCancellingId(reservation.id);

    try {
      const user = auth.currentUser;

      if (!user) {
        setActionError("Please sign in again.");
        return;
      }

      const idToken = await user.getIdToken();

      const result = await cancelReservation(
        idToken,
        reservation.id
      );

      if (!result.ok) {
        setActionError(result.message);
        return;
      }

      setSuccess(
        "Reservation cancelled successfully. Equipment availability has been restored."
      );
    } catch {
      setActionError(
        "Unable to cancel the reservation. Please try again."
      );
    } finally {
      setCancellingId(null);
    }
  }

  // =====================================================
  // RESERVATION STATISTICS
  // =====================================================

  const activeCount = reservations.filter(
    (reservation) => reservation.status === "active"
  ).length;

  const cancelledCount = reservations.filter(
    (reservation) => reservation.status === "cancelled"
  ).length;

  function formatDate(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString(
      "en-GB",
      {
        day: "numeric",
        month: "long",
        year: "numeric",
      }
    );
  }

  // =====================================================
  // USER INTERFACE
  // =====================================================

  return (
    <section className="mt-10 space-y-4">
      <h2 className="text-2xl font-bold">
        My Reservations
      </h2>

      {!loading && !error && reservations.length > 0 && (
        <div className="flex flex-wrap gap-3">
          <span className="rounded-full bg-green-100 px-4 py-2 text-sm font-medium text-green-800">
            {activeCount} active
          </span>

          <span className="rounded-full bg-gray-200 px-4 py-2 text-sm font-medium text-gray-700">
            {cancelledCount} cancelled
          </span>
        </div>
      )}

      {loading && <p>Loading your reservations...</p>}

      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
        >
          {actionError}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-800"
        >
          {success}
        </div>
      )}

      {!loading && !error && reservations.length === 0 && (
        <div className="rounded-xl bg-white p-6 text-gray-600">
          You have no reservations yet.
        </div>
      )}

      {!loading &&
        !error &&
        reservations.map((reservation) => {
          const isEditing =
            editingId === reservation.id;

          const isSaving =
            savingId === reservation.id;

          const isCancelling =
            cancellingId === reservation.id;

          const isActive =
            reservation.status === "active";

          return (
            <details
              key={reservation.id}
              className={`rounded-xl p-5 shadow-sm ${
                isActive ? "bg-white" : "bg-gray-50"
              }`}
            >
              <summary className="cursor-pointer font-semibold">
                <span className="inline-flex flex-wrap items-center gap-3">
                  <span>
                    {reservation.equipmentName} —{" "}
                    {formatDate(reservation.date)}
                  </span>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${
                      isActive
                        ? "bg-green-100 text-green-800"
                        : "bg-gray-200 text-gray-700"
                    }`}
                  >
                    {reservation.status}
                  </span>
                </span>
              </summary>

              <div className="mt-4 space-y-3 border-t pt-4">
                <p>
                  <strong>Library:</strong>{" "}
                  {locations[reservation.locationId] ??
                    reservation.locationId}
                </p>

                <p>
                  <strong>Borrowing date:</strong>{" "}
                  {formatDate(reservation.date)}
                </p>

                <p>
                  <strong>Quantity:</strong>{" "}
                  {reservation.quantity}
                </p>

                <p>
                  <strong>Status:</strong>{" "}
                  <span
                    className={`capitalize ${
                      isActive
                        ? "text-green-700"
                        : "text-gray-600"
                    }`}
                  >
                    {reservation.status}
                  </span>
                </p>

                {reservation.createdAt > 0 && (
                  <p>
                    <strong>Booked on:</strong>{" "}
                    {new Date(
                      reservation.createdAt
                    ).toLocaleString("en-GB")}
                  </p>
                )}

                {reservation.updatedAt > 0 && (
                  <p>
                    <strong>Last updated:</strong>{" "}
                    {new Date(
                      reservation.updatedAt
                    ).toLocaleString("en-GB")}
                  </p>
                )}

                {reservation.cancelledAt > 0 && (
                  <p>
                    <strong>Cancelled on:</strong>{" "}
                    {new Date(
                      reservation.cancelledAt
                    ).toLocaleString("en-GB")}
                  </p>
                )}

                {/* RESERVATION EDITING FORM */}

                {isActive && isEditing && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleUpdate(reservation);
                    }}
                    className="mt-4 space-y-5 rounded-xl border border-green-200 bg-green-50 p-5"
                  >
                    <div>
                      <h3 className="text-lg font-semibold text-green-900">
                        Edit reservation
                      </h3>

                      <p className="mt-1 text-sm text-gray-600">
                        Change your borrowing date or
                        equipment quantity.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor={`date-${reservation.id}`}
                        className="block font-medium"
                      >
                        Borrowing date
                      </label>

                      <select
                        id={`date-${reservation.id}`}
                        value={editDate}
                        disabled={isBusy}
                        onChange={(event) =>
                          setEditDate(event.target.value)
                        }
                        className="w-full rounded-lg border border-gray-300 bg-white px-4 py-3"
                        required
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
                        htmlFor={`quantity-${reservation.id}`}
                        className="block font-medium"
                      >
                        Quantity
                      </label>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={
                            isBusy ||
                            Number(editQuantity) <= 1
                          }
                          onClick={() =>
                            setEditQuantity(
                              String(
                                Math.max(
                                  1,
                                  (Number(editQuantity) || 1) - 1
                                )
                              )
                            )
                          }
                          className="h-12 w-12 rounded-lg border border-gray-300 bg-white text-xl font-semibold hover:bg-gray-100 disabled:opacity-40"
                        >
                          −
                        </button>

                        <input
                          id={`quantity-${reservation.id}`}
                          type="number"
                          min="1"
                          step="1"
                          value={editQuantity}
                          disabled={isBusy}
                          onChange={(event) =>
                            setEditQuantity(
                              event.target.value
                            )
                          }
                          className="h-12 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-4 text-center"
                          required
                        />

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setEditQuantity(
                              String(
                                (Number(editQuantity) || 0) + 1
                              )
                            )
                          }
                          className="h-12 w-12 rounded-lg border border-gray-300 bg-white text-xl font-semibold hover:bg-gray-100 disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <p className="text-sm text-gray-600">
                      Equipment availability will be
                      checked before your changes are
                      saved.
                    </p>

                    {actionError && (
                      <p
                        role="alert"
                        className="rounded-lg bg-red-100 p-3 text-sm text-red-700"
                      >
                        {actionError}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="submit"
                        disabled={
                          isBusy ||
                          !allowedDates.includes(editDate) ||
                          !Number.isSafeInteger(
                            Number(editQuantity)
                          ) ||
                          Number(editQuantity) < 1
                        }
                        className="rounded-lg bg-green-700 px-5 py-3 font-medium text-white transition-colors hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSaving
                          ? "Saving changes..."
                          : "Save changes"}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={discardEditing}
                        className="rounded-lg border border-gray-300 bg-white px-5 py-3 font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                      >
                        Discard
                      </button>
                    </div>
                  </form>
                )}

                {/* RESERVATION ACTION BUTTONS */}

                {isActive && !isEditing && (
                  <div className="flex flex-wrap gap-3 border-t pt-4">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        startEditing(reservation)
                      }
                      className="rounded-lg bg-green-700 px-5 py-3 font-medium text-white transition-colors hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Edit reservation
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleCancellation(reservation)
                      }
                      className="rounded-lg bg-red-600 px-5 py-3 font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isCancelling
                        ? "Cancelling..."
                        : "Cancel reservation"}
                    </button>
                  </div>
                )}

                {/* CANCELLED RESERVATION MESSAGE */}

                {reservation.status === "cancelled" && (
                  <div className="rounded-lg bg-gray-100 p-3 text-sm text-gray-600">
                    This reservation has been cancelled.
                    The reserved equipment is available
                    for borrowing again.
                  </div>
                )}
              </div>
            </details>
          );
        })}
    </section>
  );
}