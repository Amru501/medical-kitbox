import type { components } from "../api/schema";
import type { Person, ReadingType } from "./clinicalPolicy";

export type GlucoseContext = components["schemas"]["GlucoseContext"];
export type PersonCreate = components["schemas"]["PersonCreate"];
export type ReadingDraft = { value: string; context: GlucoseContext | ""; measuredAt: string };
export type EncounterDraft = {
  symptoms: string; medicineChanges: string; referral: boolean; followUp: string;
  readings: Partial<Record<ReadingType, ReadingDraft>>;
};
export type NewMember = {
  localId: string; person: PersonCreate; eventType: "new_member" | "birth"; eventDate: string; present: boolean;
};
export type ExistingEvent = { personId: string; eventType: "death" | "moved"; eventDate: string };
export type VisitDraft = {
  householdId: string; people: Person[]; presentIds: string[]; newMembers: NewMember[];
  events: ExistingEvent[]; encounters: Record<string, EncounterDraft>; visitedAt: string;
};
export const emptyEncounter = (): EncounterDraft => ({
  symptoms: "", medicineChanges: "", referral: false, followUp: "", readings: {},
});

