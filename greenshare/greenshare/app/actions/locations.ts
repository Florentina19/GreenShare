"use server";

import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../../lib/firebaseAdmin";

type LocationInput = {
  name: string;
  address: string;
  description: string;
  latitude: number | null;
  longitude: number | null;
};

type LocationResult =
  | { ok: true; locationId: string }
  | { ok: false; message: string };

// ======================================================
// VALIDATION
// ======================================================

function validId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value)
  );
}

function validateLocation(input: LocationInput): string | null {
  if (!input || typeof input !== "object") {
    return "Invalid library details.";
  }

  if (
    typeof input.name !== "string" ||
    !input.name.trim() ||
    input.name.length > 150
  ) {
    return "Please enter a valid library name.";
  }

  if (
    typeof input.address !== "string" ||
    !input.address.trim() ||
    input.address.length > 300
  ) {
    return "Please enter a valid address.";
  }

  if (
    typeof input.description !== "string" ||
    input.description.length > 2000
  ) {
    return "Invalid library description.";
  }

  const { latitude, longitude } = input;

  if ((latitude === null) !== (longitude === null)) {
    return "Please provide both latitude and longitude.";
  }

  if (
    latitude !== null &&
    (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90
    )
  ) {
    return "Invalid latitude.";
  }

  if (
    longitude !== null &&
    (
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    )
  ) {
    return "Invalid longitude.";
  }

  return null;
}

async function authenticate(
  idToken: string
): Promise<string | null> {
  try {
    const decoded = await adminAuth.verifyIdToken(
      idToken,
      true
    );

    return decoded.uid;
  } catch {
    return null;
  }
}

function locationData(input: LocationInput) {
  return {
    name: input.name.trim(),
    address: input.address.trim(),
    description: input.description.trim(),
    latitude: input.latitude,
    longitude: input.longitude,
  };
}

// ======================================================
// CREATE LIBRARY
// ======================================================

export async function createLocation(
  idToken: string,
  input: LocationInput
): Promise<LocationResult> {
  const validation = validateLocation(input);

  if (validation) {
    return { ok: false, message: validation };
  }

  const uid = await authenticate(idToken);

  if (!uid) {
    return {
      ok: false,
      message: "Please sign in again.",
    };
  }

  const userRef = adminDb.collection("users").doc(uid);
  const locationRef = adminDb.collection("locations").doc();

  try {
    return await adminDb.runTransaction<LocationResult>(
      async (transaction) => {
        const user = await transaction.get(userRef);

        if (user.data()?.role !== "admin") {
          return {
            ok: false,
            message: "Administrator access is required.",
          };
        }

        transaction.create(locationRef, {
          ...locationData(input),
          createdAt: FieldValue.serverTimestamp(),
          createdBy: uid,
        });

        return {
          ok: true,
          locationId: locationRef.id,
        };
      }
    );
  } catch (error) {
    console.error("Library creation failed:", error);

    return {
      ok: false,
      message: "Unable to create the library.",
    };
  }
}

// ======================================================
// UPDATE LIBRARY
// ======================================================

export async function updateLocation(
  idToken: string,
  locationId: string,
  input: LocationInput
): Promise<LocationResult> {
  if (!validId(locationId)) {
    return {
      ok: false,
      message: "Invalid library.",
    };
  }

  const validation = validateLocation(input);

  if (validation) {
    return { ok: false, message: validation };
  }

  const uid = await authenticate(idToken);

  if (!uid) {
    return {
      ok: false,
      message: "Please sign in again.",
    };
  }

  const userRef = adminDb.collection("users").doc(uid);

  const locationRef = adminDb
    .collection("locations")
    .doc(locationId);

  try {
    return await adminDb.runTransaction<LocationResult>(
      async (transaction) => {
        const user = await transaction.get(userRef);
        const location = await transaction.get(locationRef);

        if (user.data()?.role !== "admin") {
          return {
            ok: false,
            message: "Administrator access is required.",
          };
        }

        if (!location.exists) {
          return {
            ok: false,
            message: "Library not found.",
          };
        }

        transaction.update(locationRef, {
          ...locationData(input),
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: uid,
        });

        return {
          ok: true,
          locationId,
        };
      }
    );
  } catch (error) {
    console.error("Library update failed:", error);

    return {
      ok: false,
      message: "Unable to update the library.",
    };
  }
}

// ======================================================
// DELETE LIBRARY AND ASSOCIATED INVENTORY
// ======================================================

export async function deleteLocation(
  idToken: string,
  locationId: string
): Promise<LocationResult> {
  if (!validId(locationId)) {
    return {
      ok: false,
      message: "Invalid library.",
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

  const locationRef = adminDb
    .collection("locations")
    .doc(locationId);

  try {
    return await adminDb.runTransaction<LocationResult>(
      async (transaction) => {
        const user = await transaction.get(userRef);
        const location = await transaction.get(locationRef);

        if (user.data()?.role !== "admin") {
          return {
            ok: false,
            message: "Administrator access is required.",
          };
        }

        if (!location.exists) {
          return {
            ok: false,
            message: "Library not found.",
          };
        }

        const reservations = await transaction.get(
          adminDb
            .collection("reservations")
            .where("locationId", "==", locationId)
        );

        const hasActiveReservations = reservations.docs.some(
          (item) => item.data().status === "active"
        );

        if (hasActiveReservations) {
          return {
            ok: false,
            message:
              "This library has active reservations. Cancel them before deleting the library.",
          };
        }

        const equipment = await transaction.get(
          adminDb
            .collection("equipment")
            .where("locationId", "==", locationId)
        );

        const documentsToDelete = [locationRef];

        for (const item of equipment.docs) {
          const itemReservations = await transaction.get(
            adminDb
              .collection("reservations")
              .where("equipmentId", "==", item.id)
          );

          if (
            itemReservations.docs.some(
              (reservation) =>
                reservation.data().status === "active"
            )
          ) {
            return {
              ok: false,
              message:
                "Equipment in this library has active reservations.",
            };
          }

          const availability = await transaction.get(
            item.ref.collection("availability")
          );

          for (const day of availability.docs) {
            documentsToDelete.push(day.ref);
          }

          documentsToDelete.push(item.ref);
        }

        // Keep the deletion within a conservative
        // transaction size limit.
        if (documentsToDelete.length > 450) {
          return {
            ok: false,
            message:
              "This library contains too many documents for one deletion. Remove some equipment first.",
          };
        }

        // All transaction reads are completed before writes.
        for (const reference of documentsToDelete) {
          transaction.delete(reference);
        }

        return {
          ok: true,
          locationId,
        };
      }
    );
  } catch (error) {
    console.error("Library deletion failed:", error);

    return {
      ok: false,
      message: "Unable to delete the library.",
    };
  }
}