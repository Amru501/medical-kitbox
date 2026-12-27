import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  createAdminUser,
  fetchAdminUsers,
  updateAdminUser,
  type AdminUserCreate,
  type AdminUserRead,
} from "./hospitalApi";

const ROLE_LABELS: Record<AdminUserRead["role"], string> = {
  worker: "Field worker",
  doctor: "Doctor",
  hospital_admin: "Hospital admin",
  system_operator: "System operator",
};

export default function UsersPage({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<AdminUserRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AdminUserCreate["role"]>("worker");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setUsers(await fetchAdminUsers());
    } catch {
      setError("Could not load facility users.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setFormMessage(null);
    setFormError(null);
    if (password.length < 12) {
      setFormError("Password must be at least 12 characters.");
      return;
    }
    setCreating(true);
    try {
      const created = await createAdminUser({
        full_name: fullName.trim(),
        email: email.trim(),
        role,
        password,
      });
      setUsers((prev) => [created, ...prev]);
      setFullName("");
      setEmail("");
      setRole("worker");
      setPassword("");
      setFormMessage("User created.");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create user.");
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (target: AdminUserRead) => {
    setError(null);
    try {
      const updated = await updateAdminUser(target.id, { is_active: !target.is_active });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update user status.");
    }
  };

  const handleRoleChange = async (target: AdminUserRead, nextRole: AdminUserCreate["role"]) => {
    setError(null);
    try {
      const updated = await updateAdminUser(target.id, { role: nextRole });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update user role.");
    }
  };

  return (
    <section aria-labelledby="users-heading" className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="users-heading" className="text-2xl font-bold text-slate-900">
            Users
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage field workers, doctors, and administrators in your facility.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      <form
        onSubmit={(e) => { void handleCreate(e); }}
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        aria-labelledby="create-user-heading"
      >
        <h2 id="create-user-heading" className="text-lg font-semibold text-slate-900">
          Add facility user
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="block text-sm font-medium text-slate-700">Full name</span>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-md border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-slate-700">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-md border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-slate-700">Role</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminUserCreate["role"])}
              className="mt-1 min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="worker">Field worker</option>
              <option value="doctor">Doctor</option>
              <option value="hospital_admin">Hospital admin</option>
            </select>
          </label>
          <label className="block">
            <span className="block text-sm font-medium text-slate-700">Temporary password (12+ chars)</span>
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-md border border-slate-300 px-3 text-sm"
            />
          </label>
        </div>

        {formMessage ? (
          <p role="status" className="rounded-md bg-teal-50 px-3 py-2 text-sm font-medium text-teal-900">
            {formMessage}
          </p>
        ) : null}
        {formError ? (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
            {formError}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={creating}
          className="min-h-10 rounded-md bg-teal-800 px-5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
        >
          {creating ? "Creating…" : "Create user"}
        </button>
      </form>

      {error ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p role="status" className="text-base text-slate-600">Loading users…</p>
      ) : users.length === 0 ? (
        <p className="rounded-md border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No users found for this facility.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">MFA</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                return (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {u.full_name}
                      {isSelf ? (
                        <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">You</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{u.email}</td>
                    <td className="px-4 py-3">
                      {u.role === "system_operator" ? (
                        <span>{ROLE_LABELS[u.role]}</span>
                      ) : (
                        <select
                          aria-label={`Role for ${u.full_name}`}
                          value={u.role}
                          onChange={(e) => { void handleRoleChange(u, e.target.value as AdminUserCreate["role"]); }}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          <option value="worker">Field worker</option>
                          <option value="doctor">Doctor</option>
                          <option value="hospital_admin">Hospital admin</option>
                        </select>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{u.totp_enabled ? "Enabled" : "Not set"}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${u.is_active ? "bg-teal-100 text-teal-900" : "bg-slate-200 text-slate-700"}`}>
                        {u.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={isSelf && u.is_active}
                        onClick={() => { void handleToggleActive(u); }}
                        className="text-xs font-semibold text-teal-800 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {u.is_active ? "Deactivate" : "Reactivate"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
