import type {
  EncounterRecord,
  LocalRepository,
  ObservationRecord,
  PersonRecord,
  VisitRecord,
} from "../db/repository";
import type { QueueEntry, SyncItem } from "../sync/queue";
import type { PreparedVisit } from "./saveVisit";

export type LocalVisitSaveResult = {
  visitId: string;
  queuedCount: number;
};

/**
 * Save a prepared visit, any new members, status changes, encounters, and
 * observations locally in ONE SQLite transaction with state Queued, then
 * enqueue them in sync_queue and trigger background sync.
 */
export async function saveVisitLocal(
  repo: LocalRepository,
  prepared: PreparedVisit,
  options: {
    syncNow?: () => Promise<void>;
    makeId?: () => string;
    now?: () => string;
  } = {},
): Promise<LocalVisitSaveResult> {
  const makeId = options.makeId ?? (() => crypto.randomUUID());
  const timestamp = (options.now ?? (() => new Date().toISOString()))();
  const { draft } = prepared;
  const visitId = makeId();

  const newPeople: PersonRecord[] = [];
  const queueEntries: QueueEntry[] = [];

  for (const member of draft.newMembers) {
    const personRecord: PersonRecord = {
      id: member.localId,
      server_id: null,
      household_id: draft.householdId,
      full_name: member.person.full_name.trim(),
      date_of_birth: member.person.date_of_birth,
      sex: member.person.sex,
      relationship_to_head: member.person.relationship_to_head.trim(),
      blood_group: member.person.blood_group,
      phone: member.person.phone ?? null,
      email: member.person.email ?? null,
      email_verified_at: null,
      is_pregnant: member.person.is_pregnant ?? null,
      status: "active",
      status_date: null,
      visible_to_head: true,
      notes_for_doctor: member.person.notes_for_doctor ?? null,
      sync_state: "Queued",
      created_at: timestamp,
      updated_at: timestamp,
    };
    newPeople.push(personRecord);

    const personItem: SyncItem = {
      client_id: personRecord.id,
      client_timestamp: timestamp,
      operation: "create",
      kind: "person",
      household_client_id: draft.householdId,
      data: {
        full_name: personRecord.full_name,
        date_of_birth: personRecord.date_of_birth,
        sex: personRecord.sex,
        relationship_to_head: personRecord.relationship_to_head,
        blood_group: personRecord.blood_group,
        phone: personRecord.phone,
        email: personRecord.email,
        is_pregnant: personRecord.is_pregnant,
        notes_for_doctor: personRecord.notes_for_doctor,
      },
    };
    queueEntries.push({ item: personItem, state: "Queued", attempts: 0 });
  }

  const statusChanges = draft.events.map((event) => ({
    id: event.personId,
    status: event.eventType === "death" ? ("deceased" as const) : ("moved" as const),
    statusDate: event.eventDate,
    updatedAt: timestamp,
  }));

  const visitRecord: VisitRecord = {
    id: visitId,
    server_id: null,
    household_id: draft.householdId,
    worker_id: null,
    facility_id: null,
    visited_at: draft.visitedAt,
    notes: null,
    sync_state: "Queued",
    created_at: timestamp,
    updated_at: timestamp,
  };

  const eventsPayload = [
    ...draft.events.map((e) => ({
      person_client_id: e.personId,
      event_type: e.eventType,
      event_date: e.eventDate,
    })),
    ...draft.newMembers.map((m) => ({
      person_client_id: m.localId,
      event_type: m.eventType,
      event_date: m.eventDate,
    })),
  ];

  const visitItem: SyncItem = {
    client_id: visitId,
    client_timestamp: timestamp,
    operation: "create",
    kind: "visit",
    data: {
      household_client_id: draft.householdId,
      visited_at: draft.visitedAt,
      notes: null,
      people_present_client_ids: draft.presentIds,
      events: eventsPayload,
    },
  };
  queueEntries.push({ item: visitItem, state: "Queued", attempts: 0 });

  const encounters: EncounterRecord[] = [];
  const observations: ObservationRecord[] = [];

  for (const input of prepared.encounters) {
    const encounterId = makeId();
    const encounterRecord: EncounterRecord = {
      id: encounterId,
      server_id: null,
      visit_id: visitId,
      person_id: input.person_id,
      symptoms_text: input.symptoms_text ?? null,
      medicine_changes: input.medicine_changes ?? null,
      referral_flag: Boolean(input.referral_flag),
      follow_up_date: input.follow_up_date ?? null,
      sync_state: "Queued",
      created_at: timestamp,
      updated_at: timestamp,
    };
    encounters.push(encounterRecord);

    const encounterItem: SyncItem = {
      client_id: encounterId,
      client_timestamp: timestamp,
      operation: "create",
      kind: "encounter",
      data: {
        visit_client_id: visitId,
        person_client_id: input.person_id,
        symptoms_text: encounterRecord.symptoms_text,
        medicine_changes: encounterRecord.medicine_changes,
        referral_flag: encounterRecord.referral_flag,
        follow_up_date: encounterRecord.follow_up_date,
      },
    };
    queueEntries.push({ item: encounterItem, state: "Queued", attempts: 0 });

    for (const obs of input.observations ?? []) {
      const value =
        obs.type === "blood_pressure" ? Number(obs.systolic) : Number(obs.value);
      const secondary =
        obs.type === "blood_pressure" ? Number(obs.diastolic) : null;
      const glucoseContext =
        obs.type === "glucose" ? obs.glucose_context : null;

      const obsRecord: ObservationRecord = {
        id: obs.client_id,
        server_id: null,
        encounter_id: encounterId,
        type: obs.type,
        value,
        value_secondary: secondary,
        unit: obs.unit,
        glucose_context: glucoseContext,
        measured_at: obs.measured_at,
        source: obs.source,
        device_id: obs.device_id ?? null,
        client_id: obs.client_id,
        amends_id: null,
        sync_state: "Queued",
        created_at: timestamp,
      };
      observations.push(obsRecord);

      const syncObs =
        obs.type === "blood_pressure"
          ? {
              type: "blood_pressure" as const,
              systolic: value,
              diastolic: secondary!,
              unit: obs.unit,
              measured_at: obs.measured_at,
              source: obs.source,
              device_id: obs.device_id ?? null,
              client_id: obs.client_id,
            }
          : obs.type === "glucose"
            ? {
                type: "glucose" as const,
                value,
                glucose_context: obs.glucose_context,
                unit: obs.unit,
                measured_at: obs.measured_at,
                source: obs.source,
                device_id: obs.device_id ?? null,
                client_id: obs.client_id,
              }
            : {
                type: obs.type,
                value,
                unit: obs.unit,
                measured_at: obs.measured_at,
                source: obs.source,
                device_id: obs.device_id ?? null,
                client_id: obs.client_id,
              };

      const obsItem: SyncItem = {
        client_id: obs.client_id,
        client_timestamp: timestamp,
        operation: "create",
        kind: "observation",
        data: {
          encounter_client_id: encounterId,
          observation: syncObs,
        },
      };
      queueEntries.push({ item: obsItem, state: "Queued", attempts: 0 });
    }
  }

  await repo.saveVisitBundle({
    newPeople,
    statusChanges,
    visit: visitRecord,
    encounters,
    observations,
    queueEntries,
  });

  if (options.syncNow) {
    void options.syncNow().catch(() => undefined);
  }

  return { visitId, queuedCount: queueEntries.length };
}
