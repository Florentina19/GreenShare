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
    const decodedToken = await adminAuth.verifyIdToken(idToken, true);
    uid = decodedToken.uid;
  } catch {
    return { ok: false, message: "Please sign in again." };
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
        const availability = await transaction.get(availabilityRef);
        const existingReservation = await transaction.get(reservationRef);

        if (!equipment.exists || !availability.exists) {
          return {
            ok: false,
            message: "Equipment is unavailable for this date.",
          };
        }

        if (existingReservation.exists) {
          return {
            ok: false,
            message: "You already have a reservation for this equipment and date.",
          };
        }

        const equipmentData = equipment.data()!;
        const stock = availability.data()!;

        if (
          !Number.isSafeInteger(stock.available) ||
          !Number.isSafeInteger(stock.capacity) ||
          stock.available < 0 ||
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

        transaction.create(reservationRef, {
          workerId: uid,
          equipmentId,
          equipmentName: equipmentData.name,
          locationId: equipmentData.locationId,
          date,
          quantity,
          status: "active",
          createdAt: FieldValue.serverTimestamp(),
        });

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

  } catch {
    return {
      ok: false,
      message: "Unable to complete reservation. Please try again.",
    };
  }
}