"use client";

import { useState } from "react";
import { auth } from "../../lib/firebase";
import { reserveEquipment } from "../actions/reservations";

type BorrowFormProps = {
  equipmentId: string;
  date: string;
  available: number;
  onRefresh: () => void;
};

export default function BorrowForm({
  equipmentId,
  date,
  available,
  onRefresh,
}: BorrowFormProps) {
  const [quantity, setQuantity] = useState("1");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");

  async function handleBorrow(e: React.FormEvent) {
    e.preventDefault();

    if (busy || confirmed) return;

    const requested = Number(quantity);

    if (
      !Number.isSafeInteger(requested) ||
      requested < 1 ||
      requested > available
    ) {
      setMessage("Please enter a valid quantity.");
      return;
    }

    const user = auth.currentUser;

    if (!user) {
      setMessage("Please sign in again.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const idToken = await user.getIdToken();

      const result = await reserveEquipment(
        idToken,
        equipmentId,
        date,
        requested
      );

      if (result.ok) {
        setConfirmed(true);
        setMessage("Reservation successfully created!");
      } else {
        setMessage(result.message);
      }

      onRefresh();

    } catch {
      setMessage("Unable to complete the reservation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleBorrow} className="space-y-3 border-t pt-4">
      <label className="block">
        <span className="text-sm font-medium">Quantity</span>

        <input
          type="number"
          min={1}
          max={Math.max(available, 1)}
          step={1}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          disabled={busy || confirmed || available < 1}
          className="block w-full mt-1 border rounded-lg p-2"
          required
        />
      </label>

      <button
        type="submit"
        disabled={busy || confirmed || available < 1}
        className="w-full bg-green-700 text-white rounded-lg p-3 disabled:opacity-50"
      >
        {busy
          ? "Processing..."
          : confirmed
          ? "Reserved"
          : available < 1
          ? "Unavailable"
          : "Borrow equipment"}
      </button>

      {message && (
        <p
          role="status"
          className={`text-sm ${
            confirmed ? "text-green-700" : "text-red-600"
          }`}
        >
          {message}
        </p>
      )}
    </form>
  );
}