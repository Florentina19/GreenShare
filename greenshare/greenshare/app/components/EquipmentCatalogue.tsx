"use client";

import { useEffect, useState } from "react";
import {
  collection,
  doc,
  getDocsFromServer,
  getDocFromServer,
} from "firebase/firestore";
import { db } from "../../lib/firebase";
import BorrowForm from "./BorrowForm";

type Location = {
  id: string;
  name: string;
};

type Equipment = {
  id: string;
  name: string;
  description: string;
  type: string;
  locationId: string;
  capacity: number | null;
  available: number | null;
};

export default function EquipmentCatalogue() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);

  const [selectedType, setSelectedType] = useState("all");
  const [selectedLocation, setSelectedLocation] = useState("all");
  const [selectedDate, setSelectedDate] = useState("2027-02-01");

  const [refreshVersion, setRefreshVersion] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadCatalogue() {
      try {
        const [locationSnapshot, equipmentSnapshot] =
          await Promise.all([
            getDocsFromServer(collection(db, "locations")),
            getDocsFromServer(collection(db, "equipment")),
          ]);

        const locationList = locationSnapshot.docs.map((item) => ({
          id: item.id,
          name: String(item.data().name ?? "Unknown location"),
        }));

        const equipmentList = await Promise.all(
          equipmentSnapshot.docs.map(async (item) => {
            const data = item.data();

            const availabilitySnapshot = await getDocFromServer(
              doc(db, "equipment", item.id, "availability", selectedDate)
            );

            const availability = availabilitySnapshot.data();

            return {
              id: item.id,
              name: String(data.name ?? ""),
              description: String(data.description ?? ""),
              type: String(data.type ?? ""),
              locationId: String(data.locationId ?? ""),
              capacity:
                typeof availability?.capacity === "number"
                  ? availability.capacity
                  : null,
              available:
                typeof availability?.available === "number"
                  ? availability.available
                  : null,
            };
          })
        );

        if (!cancelled) {
          setLocations(locationList);
          setEquipment(equipmentList);
          setError("");
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError("Unable to load the equipment catalogue.");
          setLoading(false);
        }
      }
    }

    void loadCatalogue();

    return () => {
      cancelled = true;
    };
  }, [selectedDate, refreshVersion]);

  const filteredEquipment = equipment.filter((item) => {
    const matchesType =
      selectedType === "all" || item.type === selectedType;

    const matchesLocation =
      selectedLocation === "all" ||
      item.locationId === selectedLocation;

    return matchesType && matchesLocation;
  });

  return (
    <section className="mt-8 space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Equipment catalogue</h2>
        <p className="text-gray-600 mt-1">
          Find equipment available to borrow.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-white p-5 rounded-xl shadow-sm">

        <label className="space-y-2">
          <span>Equipment type</span>
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="w-full border rounded-lg p-3"
          >
            <option value="all">All equipment</option>
            <option value="tool">Tools</option>
            <option value="sustainability">
              Sustainability equipment
            </option>
          </select>
        </label>

        <label className="space-y-2">
          <span>Library location</span>
          <select
            value={selectedLocation}
            onChange={(e) => setSelectedLocation(e.target.value)}
            className="w-full border rounded-lg p-3"
          >
            <option value="all">All locations</option>

            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-2">
          <span>Borrowing date</span>
          <select
            value={selectedDate}
            onChange={(e) => {
              setLoading(true);
              setError("");
              setSelectedDate(e.target.value);
            }}
            className="w-full border rounded-lg p-3"
          >
            <option value="2027-02-01">1 February 2027</option>
            <option value="2027-02-02">2 February 2027</option>
            <option value="2027-02-03">3 February 2027</option>
          </select>
        </label>
      </div>

      {loading && <p>Loading equipment...</p>}

      {!loading && error && (
        <p role="alert" className="text-red-600">{error}</p>
      )}

      {!loading && !error && filteredEquipment.length === 0 && (
        <p>No matching equipment found.</p>
      )}

      {!loading && !error && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredEquipment.map((item) => (
            <article
              key={item.id}
              className="bg-white rounded-xl shadow-sm p-5 space-y-3"
            >
              <span className="text-sm text-green-700 font-semibold">
                {item.type === "tool"
                  ? "Tool"
                  : "Sustainability equipment"}
              </span>

              <h3 className="text-xl font-bold">{item.name}</h3>

              <p className="text-gray-600">{item.description}</p>

              <p>
                Library:{" "}
                {locations.find((l) => l.id === item.locationId)?.name
                  ?? "Unknown"}
              </p>

              {item.available === null ||
              item.capacity === null ? (
                <p>No availability recorded.</p>
              ) : (
                <p className="font-semibold text-green-700">
                  {item.available} of {item.capacity} available
                </p>
              )}
              {item.available !== null && item.capacity !== null && (
                <BorrowForm
                    key={`${item.id}-${selectedDate}`}
                    equipmentId={item.id}
                    date={selectedDate}
                    available={item.available}
                    onRefresh={() => setRefreshVersion((v) => v + 1)}
                />
            )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}