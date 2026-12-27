import type { CurrentUser } from "./auth/session";

export type NavPage =
  | "dashboard"
  | "households"
  | "visits"
  | "users"
  | "accessRequests"
  | "auditLogs"
  | "settings";

export type NavItem = {
  id: NavPage;
  label: string;
};

/**
 * UI role-based navigation helper. Real authorization is always enforced server-side.
 */
export function navItemsForRole(role: CurrentUser["role"]): NavItem[] {
  if (role === "doctor") {
    return [
      { id: "dashboard", label: "Dashboard" },
      { id: "households", label: "Households" },
      { id: "visits", label: "Visits" },
      { id: "accessRequests", label: "Access requests" },
      { id: "settings", label: "Settings" },
    ];
  }
  if (role === "hospital_admin") {
    return [
      { id: "dashboard", label: "Dashboard" },
      { id: "households", label: "Households" },
      { id: "users", label: "Users" },
      { id: "accessRequests", label: "Access requests" },
      { id: "auditLogs", label: "Audit logs" },
      { id: "settings", label: "Settings" },
    ];
  }
  return [];
}

export function canAccessPage(role: CurrentUser["role"], page: NavPage): boolean {
  return navItemsForRole(role).some((item) => item.id === page);
}

