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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="users-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
            Users
          </h1>
          <p className="mt-1.5 text-sm text-[#666562]">
            Manage field workers, doctors, and administrators in your facility.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Refresh
        </button>
      </div>

      <form
        onSubmit={(e) => { void handleCreate(e); }}
        className="space-y-4 rounded-2xl border border-[#e6e4df] bg-white p-6"
        aria-labelledby="create-user-heading"
      >
        <h2 id="create-user-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
          Add facility user
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="block text-xs font-medium text-[#666562]">Full name</span>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 min-h-10 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-[#666562]">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 min-h-10 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-[#666562]">Role</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminUserCreate["role"])}
              className="mt-1.5 min-h-10 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-sm"
            >
              <option value="worker">Field worker</option>
              <option value="doctor">Doctor</option>
              <option value="hospital_admin">Hospital admin</option>
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-[#666562]">Temporary password (12+ chars)</span>
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 min-h-10 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-sm"
            />
          </label>
        </div>

        {formMessage ? (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-900">
            {formMessage}
          </p>
        ) : null}
        {formError ? (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
            {formError}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={creating}
          className="min-h-10 rounded-full bg-[#0a0a0a] px-6 text-sm font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
        >
          {creating ? "Creating…" : "Create user"}
        </button>
      </form>

      {error ? (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p role="status" className="text-base text-[#666562]">Loading users…</p>
      ) : users.length === 0 ? (
        <p className="rounded-2xl border border-[#e6e4df] bg-white p-8 text-sm text-[#666562]">
          No users found for this facility.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#e6e4df] bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#e6e4df] text-xs font-medium tracking-wide text-[#666562] uppercase">
                <th className="px-5 py-3.5">Name</th>
                <th className="px-5 py-3.5">Email</th>
                <th className="px-5 py-3.5">Role</th>
                <th className="px-5 py-3.5">MFA</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efede8]">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                return (
                  <tr key={u.id} className="transition hover:bg-[#faf9f6]">
                    <td className="px-5 py-4 font-medium text-[#0a0a0a]">
                      {u.full_name}
                      {isSelf ? (
                        <span className="ml-2 rounded-full border border-[#e6e4df] bg-[#f2f1ed] px-2 py-0.5 text-xs font-medium text-[#666562]">You</span>
                      ) : null}
                    </td>
                    <td className="px-5 py-4 text-[#666562]">{u.email}</td>
                    <td className="px-5 py-4">
                      {u.role === "system_operator" ? (
                        <span>{ROLE_LABELS[u.role]}</span>
                      ) : (
                        <select
                          aria-label={`Role for ${u.full_name}`}
                          value={u.role}
                          onChange={(e) => { void handleRoleChange(u, e.target.value as AdminUserCreate["role"]); }}
                          className="rounded-lg border border-[#d6d4ce] bg-white px-2.5 py-1 text-xs"
                        >
                          <option value="worker">Field worker</option>
                          <option value="doctor">Doctor</option>
                          <option value="hospital_admin">Hospital admin</option>
                        </select>
                      )}
                    </td>
                    <td className="px-5 py-4 text-[#666562]">{u.totp_enabled ? "Enabled" : "Not set"}</td>
                    <td className="px-5 py-4">
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${u.is_active ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-[#e6e4df] bg-[#f2f1ed] text-[#666562]"}`}>
                        {u.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        disabled={isSelf && u.is_active}
                        onClick={() => { void handleToggleActive(u); }}
                        className="rounded-full border border-[#d6d4ce] bg-white px-3.5 py-1 text-xs font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:cursor-not-allowed disabled:opacity-40"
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
