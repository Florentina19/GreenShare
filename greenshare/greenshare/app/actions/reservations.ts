"use server";

import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../../lib/firebaseAdmin";

const allowedDates = [
  "2027-02-01",
  "2027-02-02",
  "2027-02-03",
];

type ReservationResult =
  | { ok: true; reservationId: string; remaining: number }
  | { ok: false; message: string };

type CancellationResult =
  | { ok: true }
  | { ok: false; message: string };

type Stock = {
  available: number;
  capacity: number;
};

// ======================================================
// VALIDATION HELPERS
// ======================================================

function validEquipmentId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value)
  );
}

function validReservationId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{64}$/.test(value)
  );
}

function validQuantity(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1
  );
}

function validStock(stock: Stock): boolean {
  return (
    Number.isSafeInteger(stock.available) &&
    Number.isSafeInteger(stock.capacity) &&
    stock.available >= 0 &&
    stock.capacity >= 0 &&
    stock.available <= stock.capacity
  );
}

function createReservationId(
  workerId: string,
  equipmentId: string,
  date: string
): string {
  return createHash("sha256")
    .update(JSON.stringify([workerId, equipmentId, date]))
    .digest("hex");
}

async function authenticate(
  idToken: string
): Promise<string | null> {
  try {
    const decodedToken = await adminAuth.verifyIdToken(
      idToken,
      true
    );

    return decodedToken.uid;
  } catch {
    return null;
  }
}

// ======================================================
// CREATE RESERVATION
// ======================================================

export async function reserveEquipment(
  idToken: string,
  equipmentId: string,
  date: string,
  quantity: number
): Promise<ReservationResult> {
  if (!validEquipmentId(equipmentId)) {
    return {
      ok: false,
      message: "Invalid equipment.",
    };
  }

  if (!allowedDates.includes(date)) {
    return {
      ok: false,
      message: "Invalid borrowing date.",
    };
  }

  if (!validQuantity(quantity)) {
    return {
      ok: false,
      message: "Invalid quantity.",
    };
  }

  const uid = await authenticate(idToken);

  if (!uid) {
    return {
      ok: false,
      message: "Please sign in again.",
    };
  }

  const reservationId = createReservationId(
    uid,
    equipmentId,
    date
  );

  const userRef = adminDb.collection("users").doc(uid);

  const equipmentRef = adminDb
    .collection("equipment")
    .doc(equipmentId);

  const availabilityRef = equipmentRef
    .collection("availability")
    .doc(date);

  const reservationRef = adminDb
    .collection("reservations")
    .doc(reservationId);

  try {
    return await adminDb.runTransaction<ReservationResult>(
      async (transaction) => {
        const user = await transaction.get(userRef);

        // Only workers can create reservations.
        if (user.data()?.role !== "worker") {
          return {
            ok: false,
            message: "Only workers can make reservations.",
          };
        }

        const equipment = await transaction.get(equipmentRef);

        const availability = await transaction.get(
          availabilityRef
        );

        const existingReservation = await transaction.get(
          reservationRef
        );

        if (!equipment.exists || !availability.exists) {
          return {
            ok: false,
            message: "Equipment is unavailable for this date.",
          };
        }

        // Allow previously cancelled reservations
        // to be booked again.
        if (
          existingReservation.exists &&
          existingReservation.data()?.status !== "cancelled"
        ) {
          return {
            ok: false,
            message:
              "You already have a reservation for this equipment and date.",
          };
        }

        const equipmentData = equipment.data()!;
        const stock = availability.data()!;

        if (
          !validStock({
            available: stock.available,
            capacity: stock.capacity,
          })
        ) {
          return {
            ok: false,
            message: "Invalid equipment availability.",
          };
        }

        if (quantity > stock.available) {
          return {
            ok: false,
            message: "Not enough equipment available.",
          };
        }

        if (
          typeof equipmentData.name !== "string" ||
          typeof equipmentData.locationId !== "string"
        ) {
          return {
            ok: false,
            message: "Invalid equipment details.",
          };
        }

        const remaining = stock.available - quantity;

        const reservationData = {
          workerId: uid,
          equipmentId,
          equipmentName: equipmentData.name,
          locationId: equipmentData.locationId,
          date,
          quantity,
          status: "active",
          createdAt: FieldValue.serverTimestamp(),
        };

        if (existingReservation.exists) {
          transaction.set(
            reservationRef,
            reservationData
          );
        } else {
          transaction.create(
            reservationRef,
            reservationData
          );
        }

        transaction.update(availabilityRef, {
          available: remaining,
        });

        return {
          ok: true,
          reservationId,
          remaining,
        };
      }
    );
  } catch (error) {
    console.error("Reservation creation failed:", error);

    return {
      ok: false,
      message:
        "Unable to complete reservation. Please try again.",
    };
  }
}

// ======================================================
// CANCEL RESERVATION
// Workers: own reservations only.
// Administrators: any reservation.
// ======================================================

export async function cancelReservation(
  idToken: string,
  reservationId: string
): Promise<CancellationResult> {
  if (!validReservationId(reservationId)) {
    return {
      ok: false,
      message: "Invalid reservation.",
    };
  }

  const uid = await authenticate(idToken);

  if (!uid) {
    return {
      ok: false,
      message: "Please sign in again.",
    };
  }

  const userRef = adminDb.collection("users").doc(uid);

  const reservationRef = adminDb
    .collection("reservations")
    .doc(reservationId);

  try {
    return await adminDb.runTransaction<CancellationResult>(
      async (transaction) => {
        const user = await transaction.get(userRef);

        const reservation = await transaction.get(
          reservationRef
        );

        const role = user.data()?.role;

        if (role !== "worker" && role !== "admin") {
          return {
            ok: false,
            message:
              "You are not authorised to manage reservations.",
          };
        }

        if (!reservation.exists) {
          return {
            ok: false,
            message: "Reservation not found.",
          };
        }

        const data = reservation.data()!;

        // Administrators can cancel any reservation.
        // Workers can only cancel their own.
        if (role !== "admin" && data.workerId !== uid) {
          return {
            ok: false,
            message: "You cannot manage this reservation.",
          };
        }

        // Idempotency: prevent double stock restoration.
        if (data.status === "cancelled") {
          return { ok: true };
        }

        if (data.status !== "active") {
          return {
            ok: false,
            message: "This reservation cannot be cancelled.",
          };
        }

        if (
          !validEquipmentId(data.equipmentId) ||
          !allowedDates.includes(data.date) ||
          !validQuantity(data.quantity)
        ) {
          return {
            ok: false,
            message: "Invalid reservation data.",
          };
        }

        const availabilityRef = adminDb
          .collection("equipment")
          .doc(data.equipmentId)
          .collection("availability")
          .doc(data.date);

        const availability = await transaction.get(
          availabilityRef
        );

        if (!availability.exists) {
          return {
            ok: false,
            message: "Equipment availability not found.",
          };
        }

        const stock = availability.data()!;

        if (
          !validStock({
            available: stock.available,
            capacity: stock.capacity,
          }) ||
          data.quantity > stock.capacity - stock.available
        ) {
          return {
            ok: false,
            message: "Invalid equipment availability.",
          };
        }

        const restoredAvailability =
          stock.available + data.quantity;

        // Restore the reserved equipment quantity.
        transaction.update(availabilityRef, {
          available: restoredAvailability,
        });

        // Record cancellation and responsible user.
        transaction.update(reservationRef, {
          status: "cancelled",
          cancelledAt: FieldValue.serverTimestamp(),
          cancelledBy: uid,
          cancelledByRole: role,
        });

        return { ok: true };
      }
    );
  } catch (error) {
    console.error("Reservation cancellation failed:", error);

    return {
      ok: false,
      message:
        "Unable to cancel reservation. Please try again.",
    };
  }
}

// ======================================================
// UPDATE RESERVATION
// Workers: own reservations only.
// Administrators: any reservation.
// ======================================================

export async function updateReservation(
  idToken: string,
  reservationId: string,
  newDate: string,
  newQuantity: number
): Promise<ReservationResult> {
  if (!validReservationId(reservationId)) {
    return {
      ok: false,
      message: "Invalid reservation.",
    };
  }

  if (!allowedDates.includes(newDate)) {
    return {
      ok: false,
      message: "Invalid borrowing date.",
    };
  }

  if (!validQuantity(newQuantity)) {
    return {
      ok: false,
      message: "Invalid quantity.",
    };
  }

  const uid = await authenticate(idToken);

  if (!uid) {
    return {
      ok: false,
      message: "Please sign in again.",
    };
  }

  const userRef = adminDb.collection("users").doc(uid);

  const reservationRef = adminDb
    .collection("reservations")
    .doc(reservationId);

  try {
    return await adminDb.runTransaction<ReservationResult>(
      async (transaction) => {
        const user = await transaction.get(userRef);

        const reservation = await transaction.get(
          reservationRef
        );

        const role = user.data()?.role;

        if (role !== "worker" && role !== "admin") {
          return {
            ok: false,
            message:
              "You are not authorised to manage reservations.",
          };
        }

        if (!reservation.exists) {
          return {
            ok: false,
            message: "Reservation not found.",
          };
        }

        const data = reservation.data()!;

        // Administrators can edit any reservation.
        // Workers can only edit their own.
        if (role !== "admin" && data.workerId !== uid) {
          return {
            ok: false,
            message: "You cannot manage this reservation.",
          };
        }

        if (data.status !== "active") {
          return {
            ok: false,
            message: "Only active reservations can be edited.",
          };
        }

        if (
          typeof data.workerId !== "string" ||
          !data.workerId ||
          !validEquipmentId(data.equipmentId) ||
          typeof data.equipmentName !== "string" ||
          typeof data.locationId !== "string" ||
          !allowedDates.includes(data.date) ||
          !validQuantity(data.quantity)
        ) {
          return {
            ok: false,
            message: "Invalid reservation data.",
          };
        }

        // Preserve the original worker's identity.
        const originalWorkerId = data.workerId;

        const equipmentRef = adminDb
          .collection("equipment")
          .doc(data.equipmentId);

        const oldAvailabilityRef = equipmentRef
          .collection("availability")
          .doc(data.date);

        const newAvailabilityRef = equipmentRef
          .collection("availability")
          .doc(newDate);

        const oldAvailability = await transaction.get(
          oldAvailabilityRef
        );

        if (!oldAvailability.exists) {
          return {
            ok: false,
            message:
              "Original equipment availability not found.",
          };
        }

        const oldStock = oldAvailability.data()!;

        if (
          !validStock({
            available: oldStock.available,
            capacity: oldStock.capacity,
          }) ||
          data.quantity >
            oldStock.capacity - oldStock.available
        ) {
          return {
            ok: false,
            message:
              "Invalid original equipment availability.",
          };
        }

        // ==============================================
        // SAME DATE: UPDATE QUANTITY
        // ==============================================

        if (newDate === data.date) {
          const availableIncludingReservation =
            oldStock.available + data.quantity;

          if (newQuantity > availableIncludingReservation) {
            return {
              ok: false,
              message: "Not enough equipment available.",
            };
          }

          const remaining =
            availableIncludingReservation - newQuantity;

          transaction.update(oldAvailabilityRef, {
            available: remaining,
          });

          transaction.update(reservationRef, {
            quantity: newQuantity,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: uid,
            updatedByRole: role,
          });

          return {
            ok: true,
            reservationId,
            remaining,
          };
        }

        // ==============================================
        // DIFFERENT DATE: TRANSFER RESERVATION
        // ==============================================

        // Use the original worker's ID, NOT the
        // administrator's ID.
        const newReservationId = createReservationId(
          originalWorkerId,
          data.equipmentId,
          newDate
        );

        const newReservationRef = adminDb
          .collection("reservations")
          .doc(newReservationId);

        const newAvailability = await transaction.get(
          newAvailabilityRef
        );

        const existingReservation = await transaction.get(
          newReservationRef
        );

        if (
          existingReservation.exists &&
          existingReservation.data()?.status !== "cancelled"
        ) {
          return {
            ok: false,
            message:
              "This worker already has a reservation for this equipment on the selected date.",
          };
        }

        if (!newAvailability.exists) {
          return {
            ok: false,
            message:
              "Equipment is unavailable on the selected date.",
          };
        }

        const newStock = newAvailability.data()!;

        if (
          !validStock({
            available: newStock.available,
            capacity: newStock.capacity,
          })
        ) {
          return {
            ok: false,
            message: "Invalid equipment availability.",
          };
        }

        if (newQuantity > newStock.available) {
          return {
            ok: false,
            message:
              "Not enough equipment available on the selected date.",
          };
        }

        const remaining =
          newStock.available - newQuantity;

        // Restore equipment stock on the original date.
        transaction.update(oldAvailabilityRef, {
          available: oldStock.available + data.quantity,
        });

        // Deduct equipment stock from the new date.
        transaction.update(newAvailabilityRef, {
          available: remaining,
        });

        // Create the reservation under its new ID,
        // preserving the original worker ownership.
        transaction.set(newReservationRef, {
          workerId: originalWorkerId,
          equipmentId: data.equipmentId,
          equipmentName: data.equipmentName,
          locationId: data.locationId,
          date: newDate,
          quantity: newQuantity,
          status: "active",
          createdAt:
            data.createdAt ?? FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: uid,
          updatedByRole: role,
        });

        // Remove the original reservation document.
        transaction.delete(reservationRef);

        return {
          ok: true,
          reservationId: newReservationId,
          remaining,
        };
      }
    );
  } catch (error) {
    console.error("Reservation update failed:", error);

    return {
      ok: false,
      message:
        "Unable to update reservation. Please try again.",
    };
  }
}