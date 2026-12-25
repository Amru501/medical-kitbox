export type AppTab = "households" | "visits" | "followUps" | "settings";

export type AppRoute =
  | { name: "tab"; tab: AppTab }
  | { name: "household-new" }
  | { name: "household"; householdId: string }
  | { name: "member-new"; householdId: string }
  | { name: "member"; householdId: string; personId: string }
  | { name: "consent"; householdId: string }
  | { name: "visit-new"; householdId: string };

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

export function parseHash(hash: string): AppRoute {
  const path = (hash.startsWith("#") ? hash.slice(1) : hash) || "/";
  if (path === "/visits") {
    return { name: "tab", tab: "visits" };
  }
  if (path === "/follow-ups") {
    return { name: "tab", tab: "followUps" };
  }
  if (path === "/settings") {
    return { name: "tab", tab: "settings" };
  }
  if (path === "/households/new") {
    return { name: "household-new" };
  }
  const consent = path.match(new RegExp(`^/households/(${UUID})/consent$`));
  if (consent) {
    return { name: "consent", householdId: consent[1] };
  }
  const visitNew = path.match(new RegExp(`^/households/(${UUID})/visits/new$`));
  if (visitNew) return { name: "visit-new", householdId: visitNew[1] };
  const memberNew = path.match(new RegExp(`^/households/(${UUID})/members/new$`));
  if (memberNew) {
    return { name: "member-new", householdId: memberNew[1] };
  }
  const member = path.match(new RegExp(`^/households/(${UUID})/members/(${UUID})$`));
  if (member) {
    return { name: "member", householdId: member[1], personId: member[2] };
  }
  const household = path.match(new RegExp(`^/households/(${UUID})$`));
  if (household) {
    return { name: "household", householdId: household[1] };
  }
  return { name: "tab", tab: "households" };
}

export function toHash(route: AppRoute): string {
  switch (route.name) {
    case "tab":
      if (route.tab === "visits") {
        return "#/visits";
      }
      if (route.tab === "followUps") {
        return "#/follow-ups";
      }
      if (route.tab === "settings") {
        return "#/settings";
      }
      return "#/households";
    case "household-new":
      return "#/households/new";
    case "household":
      return `#/households/${route.householdId}`;
    case "member-new":
      return `#/households/${route.householdId}/members/new`;
    case "member":
      return `#/households/${route.householdId}/members/${route.personId}`;
    case "consent":
      return `#/households/${route.householdId}/consent`;
    case "visit-new":
      return `#/households/${route.householdId}/visits/new`;
  }
}

export function go(route: AppRoute): void {
  const next = toHash(route);
  if (window.location.hash === next) {
    return;
  }
  window.location.hash = next;
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
