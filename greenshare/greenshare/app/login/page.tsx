"use client";

import { useState } from "react";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDocFromServer } from "firebase/firestore";
import { auth, db } from "../../lib/firebase";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    let authenticated = false;

    try {
      const result = await signInWithEmailAndPassword(
        auth,
        email,
        password
      );

      authenticated = true;

      const userRef = doc(db, "users", result.user.uid);
      const userSnapshot = await getDocFromServer(userRef);

      if (!userSnapshot.exists()) {
        await signOut(auth);
        setMessage("No GreenShare user profile found.");
        return;
      }

      const profile = userSnapshot.data();

      if (profile.role !== "admin" && profile.role !== "worker") {
        await signOut(auth);
        setMessage("Invalid user role.");
        return;
      }

      router.replace(
        profile.role === "admin" ? "/admin" : "/worker"
      );

    } catch {
      if (authenticated) {
        await signOut(auth).catch(() => undefined);
        setMessage("Unable to verify your user profile.");
      } else {
        setMessage("Login failed. Check your credentials.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-green-50 text-gray-900">
      <form
        onSubmit={handleLogin}
        className="bg-white p-8 rounded-xl shadow-lg w-full max-w-md space-y-5"
      >
        <h1 className="text-3xl font-bold text-green-700">
          GreenShare
        </h1>

        <p>Sign in to your account</p>

        <label htmlFor="email">Email address</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full border rounded-lg p-3"
          required
        />

        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full border rounded-lg p-3"
          required
        />

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-green-700 text-white rounded-lg p-3 disabled:opacity-50"
        >
          {loading ? "Signing in..." : "Sign in"}
        </button>

        <p role="status">{message}</p>
      </form>
    </main>
  );
}