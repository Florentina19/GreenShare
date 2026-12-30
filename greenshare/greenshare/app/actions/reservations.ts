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

// ======================================================
// CREATE RESERVATION
// ======================================================

export async function reserveEquipment(
  idToken: string,
  equipmentId: string,
  date: string,
  quantity: number
): Promise<ReservationResult> {
  if (
    typeof equipmentId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(equipmentId)
  ) {
    return { ok: false, message: "Invalid equipment." };
  }

  if (!allowedDates.includes(date)) {
    return { ok: false, message: "Invalid borrowing date." };
  }

  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    return { ok: false, message: "Invalid quantity." };
  }

  let uid: string;

  try {
    const decodedToken = await adminAuth.verifyIdToken(
      idToken,
      true
    );

    uid = decodedToken.uid;
  } catch {
    return {
      ok: false,
      message: "Please sign in again.",
    };
  }

  const reservationId = createHash("sha256")
    .update(JSON.stringify([uid, equipmentId, date]))
    .digest("hex");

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

        // Allow rebooking only if the previous reservation
        // was cancelled.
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
          !Number.isSafeInteger(stock.available) ||
          !Number.isSafeInteger(stock.capacity) ||
          stock.available < 0 ||
          stock.capacity < 0 ||
          stock.available > stock.capacity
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
          // Replace the cancelled reservation with
          // a new active reservation.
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
// ======================================================

export async function cancelReservation(
  idToken: string,
  reservationId: string
): Promise<CancellationResult> {
  if (
    typeof reservationId !== "string" ||
    !/^[a-f0-9]{64}$/.test(reservationId)
  ) {
    return {
      ok: false,
      message: "Invalid reservation.",
    };
  }

  let uid: string;

  try {
    const decodedToken = await adminAuth.verifyIdToken(
      idToken,
      true
    );

    uid = decodedToken.uid;
  } catch {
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

        // Verify the worker role.
        if (user.data()?.role !== "worker") {
          return {
            ok: false,
            message: "Only workers can cancel reservations.",
          };
        }

        if (!reservation.exists) {
          return {
            ok: false,
            message: "Reservation not found.",
          };
        }

        const data = reservation.data()!;

        // Workers can only cancel their own reservations.
        if (data.workerId !== uid) {
          return {
            ok: false,
            message: "You cannot cancel this reservation.",
          };
        }

        // Prevent repeated cancellation from restoring
        // equipment availability more than once.
        if (data.status === "cancelled") {
          return { ok: true };
        }

        if (data.status !== "active") {
          return {
            ok: false,
            message: "This reservation cannot be cancelled.",
          };
        }

        // Validate stored reservation data.
        if (
          typeof data.equipmentId !== "string" ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(data.equipmentId) ||
          !allowedDates.includes(data.date) ||
          !Number.isSafeInteger(data.quantity) ||
          data.quantity < 1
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

        // Ensure restored availability cannot exceed
        // the original equipment capacity.
        if (
          !Number.isSafeInteger(stock.available) ||
          !Number.isSafeInteger(stock.capacity) ||
          stock.available < 0 ||
          stock.capacity < 0 ||
          stock.available > stock.capacity ||
          data.quantity > stock.capacity - stock.available
        ) {
          return {
            ok: false,
            message: "Invalid equipment availability.",
          };
        }

        const restoredAvailability =
          stock.available + data.quantity;

        // Restore equipment stock.
        transaction.update(availabilityRef, {
          available: restoredAvailability,
        });

        // Mark the reservation as cancelled.
        transaction.update(reservationRef, {
          status: "cancelled",
          cancelledAt: FieldValue.serverTimestamp(),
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
// ======================================================
export async function updateReservation(
  idToken: string,
  reservationId: string,
  newDate: string,
  newQuantity: number
): Promise<ReservationResult> {
  if (
    typeof reservationId !== "string" ||
    !/^[a-f0-9]{64}$/.test(reservationId)
  ) {
    return { ok: false, message: "Invalid reservation." };
  }

  if (!allowedDates.includes(newDate)) {
    return { ok: false, message: "Invalid borrowing date." };
  }

  if (!Number.isSafeInteger(newQuantity) || newQuantity < 1) {
    return { ok: false, message: "Invalid quantity." };
  }

  let uid: string;

  try {
    const decodedToken = await adminAuth.verifyIdToken(
      idToken,
      true
    );

    uid = decodedToken.uid;
  } catch {
    return { ok: false, message: "Please sign in again." };
  }

  const userRef = adminDb.collection("users").doc(uid);

  const reservationRef = adminDb
    .collection("reservations")
    .doc(reservationId);

  try {
    return await adminDb.runTransaction<ReservationResult>(
      async (transaction) => {
        const user = await transaction.get(userRef);
        const reservation = await transaction.get(reservationRef);

        if (user.data()?.role !== "worker") {
          return {
            ok: false,
            message: "Only workers can edit reservations.",
          };
        }

        if (!reservation.exists) {
          return {
            ok: false,
            message: "Reservation not found.",
          };
        }

        const data = reservation.data()!;

        if (data.workerId !== uid) {
          return {
            ok: false,
            message: "You cannot edit this reservation.",
          };
        }

        if (data.status !== "active") {
          return {
            ok: false,
            message: "Only active reservations can be edited.",
          };
        }

        if (
          typeof data.equipmentId !== "string" ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(data.equipmentId) ||
          !allowedDates.includes(data.date) ||
          !Number.isSafeInteger(data.quantity) ||
          data.quantity < 1
        ) {
          return {
            ok: false,
            message: "Invalid reservation data.",
          };
        }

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
            message: "Original equipment availability not found.",
          };
        }

        const oldStock = oldAvailability.data()!;

        function validStock(stock: {
          available: number;
          capacity: number;
        }) {
          return (
            Number.isSafeInteger(stock.available) &&
            Number.isSafeInteger(stock.capacity) &&
            stock.available >= 0 &&
            stock.capacity >= 0 &&
            stock.available <= stock.capacity
          );
        }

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
            message: "Invalid original equipment availability.",
          };
        }

        // ============================================
        // SAME DATE: CHANGE QUANTITY
        // ============================================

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
          });

          return {
            ok: true,
            reservationId,
            remaining,
          };
        }

        // ============================================
        // DIFFERENT DATE: TRANSFER RESERVATION
        // ============================================

        const newReservationId = createHash("sha256")
          .update(
            JSON.stringify([
              uid,
              data.equipmentId,
              newDate,
            ])
          )
          .digest("hex");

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
              "You already have a reservation for this equipment on the selected date.",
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

        // Restore stock on the original date.
        transaction.update(oldAvailabilityRef, {
          available: oldStock.available + data.quantity,
        });

        // Deduct stock from the new date.
        transaction.update(newAvailabilityRef, {
          available: remaining,
        });

        // Create the reservation under its new deterministic ID.
        transaction.set(newReservationRef, {
          workerId: uid,
          equipmentId: data.equipmentId,
          equipmentName: data.equipmentName,
          locationId: data.locationId,
          date: newDate,
          quantity: newQuantity,
          status: "active",
          createdAt:
            data.createdAt ?? FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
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