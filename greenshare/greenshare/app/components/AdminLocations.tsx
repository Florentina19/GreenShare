"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { auth, db } from "../../lib/firebase";

import {
  createLocation,
  updateLocation,
  deleteLocation,
} from "../actions/locations";

type Location = {
  id: string;
  name: string;
  address: string;
  description: string;
  latitude: number | null;
  longitude: number | null;
};

type LocationForm = {
  name: string;
  address: string;
  description: string;
  latitude: string;
  longitude: string;
};

const emptyForm: LocationForm = {
  name: "",
  address: "",
  description: "",
  latitude: "",
  longitude: "",
};

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-gray-900";

export default function AdminLocations() {
  const [locations, setLocations] = useState<Location[]>([]);

  const [equipmentCounts, setEquipmentCounts] = useState<
    Record<string, number>
  >({});

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(
    null
  );

  const [form, setForm] = useState<LocationForm>(emptyForm);

  // =====================================================
  // REAL-TIME DATA
  // =====================================================

  useEffect(() => {
    const stopLocations = onSnapshot(
      collection(db, "locations"),
      (snapshot) => {
        const items = snapshot.docs.map((item) => {
          const data = item.data();

          return {
            id: item.id,
            name: String(data.name ?? ""),
            address: String(data.address ?? ""),
            description: String(data.description ?? ""),
            latitude:
              typeof data.latitude === "number"
                ? data.latitude
                : null,
            longitude:
              typeof data.longitude === "number"
                ? data.longitude
                : null,
          };
        });

        items.sort((a, b) => a.name.localeCompare(b.name));

        setLocations(items);
        setLoading(false);
      },
      () => {
        setError("Unable to load libraries.");
        setLoading(false);
      }
    );

    const stopEquipment = onSnapshot(
      collection(db, "equipment"),
      (snapshot) => {
        const counts: Record<string, number> = {};

        snapshot.docs.forEach((item) => {
          const locationId = String(
            item.data().locationId ?? ""
          );

          counts[locationId] =
            (counts[locationId] ?? 0) + 1;
        });

        setEquipmentCounts(counts);
      },
      () => {
        setError("Unable to load equipment counts.");
      }
    );

    return () => {
      stopLocations();
      stopEquipment();
    };
  }, []);

  // =====================================================
  // FORM MANAGEMENT
  // =====================================================

  function openCreate() {
    setEditingId(null);
    setForm({ ...emptyForm });
    setError("");
    setSuccess("");
    setFormOpen(true);
  }

  function openEdit(location: Location) {
    setEditingId(location.id);

    setForm({
      name: location.name,
      address: location.address,
      description: location.description,
      latitude: location.latitude?.toString() ?? "",
      longitude: location.longitude?.toString() ?? "",
    });

    setError("");
    setSuccess("");
    setFormOpen(true);
  }

  function closeForm() {
    if (busy) return;

    setFormOpen(false);
    setEditingId(null);
    setForm({ ...emptyForm });
    setError("");
  }

  function updateField(
    field: keyof LocationForm,
    value: string
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  // =====================================================
  // SAVE LIBRARY
  // =====================================================

  async function handleSave() {
    if (busy) return;

    setError("");
    setSuccess("");

    const user = auth.currentUser;

    if (!user) {
      setError("Please sign in again.");
      return;
    }

    const input = {
      name: form.name.trim(),
      address: form.address.trim(),
      description: form.description.trim(),

      latitude:
        form.latitude.trim() === ""
          ? null
          : Number(form.latitude),

      longitude:
        form.longitude.trim() === ""
          ? null
          : Number(form.longitude),
    };

    setBusy(true);

    try {
      const token = await user.getIdToken();

      const result = editingId
        ? await updateLocation(token, editingId, input)
        : await createLocation(token, input);

      if (!result.ok) {
        setError(result.message);
        return;
      }

      // Update immediately without a page refresh.
      setLocations((previous) =>
        previous
          .filter((item) => item.id !== result.locationId)
          .concat({
            id: result.locationId,
            ...input,
          })
          .sort((a, b) => a.name.localeCompare(b.name))
      );

      setSuccess(
        editingId
          ? "Library updated successfully."
          : "Library created successfully."
      );

      setFormOpen(false);
      setEditingId(null);
      setForm({ ...emptyForm });
    } catch {
      setError("Unable to save the library.");
    } finally {
      setBusy(false);
    }
  }

  // =====================================================
  // DELETE LIBRARY
  // =====================================================

  async function handleDelete(location: Location) {
    if (busy) return;

    const confirmed = window.confirm(
      `Permanently delete "${location.name}" and all its equipment?\n\n` +
        "Libraries with active reservations cannot be deleted.\n\n" +
        "This action cannot be undone."
    );

    if (!confirmed) return;

    setError("");
    setSuccess("");
    setBusy(true);

    try {
      const user = auth.currentUser;

      if (!user) {
        setError("Please sign in again.");
        return;
      }

      const token = await user.getIdToken();

      const result = await deleteLocation(
        token,
        location.id
      );

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setLocations((previous) =>
        previous.filter(
          (item) => item.id !== location.id
        )
      );

      setSuccess(
        "Library and associated equipment deleted successfully."
      );
    } catch {
      setError("Unable to delete the library.");
    } finally {
      setBusy(false);
    }
  }

  // =====================================================
  // INTERFACE
  // =====================================================

  return (
    <section className="mt-10 space-y-6 text-gray-900">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">
            Library Management
          </h2>

          <p className="mt-1 text-gray-600">
            Manage GreenShare library locations.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || formOpen}
          onClick={openCreate}
          className="rounded-lg bg-green-700 px-5 py-3 font-medium text-white hover:bg-green-800 disabled:opacity-50"
        >
          + Add library
        </button>
      </div>

      {/* STATISTICS */}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-sm text-gray-500">
            Total libraries
          </p>

          <p className="mt-2 text-3xl font-bold">
            {locations.length}
          </p>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-sm text-gray-500">
            Equipment listings
          </p>

          <p className="mt-2 text-3xl font-bold text-green-700">
            {Object.values(equipmentCounts).reduce(
              (total, count) => total + count,
              0
            )}
          </p>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <p className="text-sm text-gray-500">
            Map-ready libraries
          </p>

          <p className="mt-2 text-3xl font-bold text-green-700">
            {
              locations.filter(
                (item) =>
                  item.latitude !== null &&
                  item.longitude !== null
              ).length
            }
          </p>
        </div>
      </div>

      {error && !formOpen && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
        >
          {error}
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

      {/* LIBRARY CARDS */}

      {loading ? (
        <p className="py-6 text-center text-gray-500">
          Loading libraries...
        </p>
      ) : locations.length === 0 ? (
        <div className="rounded-xl bg-white p-8 text-center shadow-sm">
          <p className="font-medium">
            No libraries have been added yet.
          </p>

          <p className="mt-2 text-gray-500">
            Add your first GreenShare library to get started.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {locations.map((location) => (
            <article
              key={location.id}
              className="flex flex-col overflow-hidden rounded-xl bg-white shadow-sm"
            >
              <div className="bg-green-800 p-5 text-white">
                <p className="text-xs uppercase tracking-wider text-green-200">
                  GreenShare library
                </p>

                <h3 className="mt-1 text-xl font-bold">
                  {location.name}
                </h3>
              </div>

              <div className="flex flex-1 flex-col gap-4 p-5">
                <div>
                  <p className="text-sm font-medium text-gray-500">
                    Address
                  </p>

                  <p className="mt-1">
                    {location.address}
                  </p>
                </div>

                <p className="text-sm text-gray-600">
                  {location.description ||
                    "No description provided."}
                </p>

                <div className="rounded-lg bg-green-50 p-4">
                  <p className="text-sm text-green-700">
                    Equipment listings
                  </p>

                  <p className="text-2xl font-bold text-green-800">
                    {equipmentCounts[location.id] ?? 0}
                  </p>
                </div>

                {location.latitude !== null &&
                location.longitude !== null ? (
                  <div className="text-sm">
                    <span className="font-medium text-green-700">
                      Map coordinates configured
                    </span>

                    <p className="mt-1 text-gray-500">
                      {location.latitude.toFixed(5)},{" "}
                      {location.longitude.toFixed(5)}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-amber-700">
                    Map coordinates not configured
                  </p>
                )}

                <div className="mt-auto flex gap-3 border-t pt-4">
                  <button
                    type="button"
                    disabled={busy || formOpen}
                    onClick={() => openEdit(location)}
                    className="flex-1 rounded-lg bg-green-700 px-4 py-3 font-medium text-white hover:bg-green-800 disabled:opacity-50"
                  >
                    Edit library
                  </button>

                  <button
                    type="button"
                    disabled={busy || formOpen}
                    onClick={() => handleDelete(location)}
                    className="rounded-lg border border-red-200 px-4 py-3 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* CREATE / EDIT DIALOG */}

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="library-form-title"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSave();
            }}
            className="max-h-[90vh] w-full max-w-lg space-y-5 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3
              id="library-form-title"
              className="text-xl font-bold"
            >
              {editingId ? "Edit library" : "Add library"}
            </h3>

            <fieldset disabled={busy} className="space-y-4">
              <label className="block space-y-2">
                <span className="font-medium">
                  Library name
                </span>

                <input
                  required
                  maxLength={150}
                  value={form.name}
                  onChange={(e) =>
                    updateField("name", e.target.value)
                  }
                  placeholder="GreenShare Central"
                  className={inputClass}
                />
              </label>

              <label className="block space-y-2">
                <span className="font-medium">
                  Address
                </span>

                <input
                  required
                  maxLength={300}
                  value={form.address}
                  onChange={(e) =>
                    updateField("address", e.target.value)
                  }
                  placeholder="Nottingham, United Kingdom"
                  className={inputClass}
                />
              </label>

              <label className="block space-y-2">
                <span className="font-medium">
                  Description
                </span>

                <textarea
                  rows={3}
                  maxLength={2000}
                  value={form.description}
                  onChange={(e) =>
                    updateField(
                      "description",
                      e.target.value
                    )
                  }
                  className={inputClass}
                />
              </label>

              <div className="rounded-xl bg-gray-50 p-4">
                <h4 className="font-semibold">
                  Geographic coordinates
                </h4>

                <p className="mb-4 mt-1 text-sm text-gray-500">
                  Optional. Used to display the library on
                  the interactive map.
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-2">
                    <span className="text-sm font-medium">
                      Latitude
                    </span>

                    <input
                      type="number"
                      min="-90"
                      max="90"
                      step="any"
                      placeholder="52.9548"
                      value={form.latitude}
                      onChange={(e) =>
                        updateField(
                          "latitude",
                          e.target.value
                        )
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="space-y-2">
                    <span className="text-sm font-medium">
                      Longitude
                    </span>

                    <input
                      type="number"
                      min="-180"
                      max="180"
                      step="any"
                      placeholder="-1.1581"
                      value={form.longitude}
                      onChange={(e) =>
                        updateField(
                          "longitude",
                          e.target.value
                        )
                      }
                      className={inputClass}
                    />
                  </label>
                </div>
              </div>
            </fieldset>

            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}

            <div className="flex gap-3">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-lg bg-green-700 px-5 py-3 font-medium text-white hover:bg-green-800 disabled:opacity-50"
              >
                {busy
                  ? "Saving..."
                  : editingId
                    ? "Save changes"
                    : "Create library"}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={closeForm}
                className="rounded-lg border border-gray-300 px-5 py-3 font-medium"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}