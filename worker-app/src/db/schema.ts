export type SqlValue = string | number | null;

export interface SqlExecutor {
  execute(sql: string, inTransaction?: boolean): Promise<void>;
  run(sql: string, params?: SqlValue[], inTransaction?: boolean): Promise<void>;
  query<T extends Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  beginTransaction(): Promise<void>;
  commitTransaction(): Promise<void>;
  rollbackTransaction(): Promise<void>;
}

export type Migration = {
  version: number;
  statements: string[];
};

const SYNC_STATE_CHECK = "sync_state IN ('Draft', 'Queued', 'Syncing', 'Synced', 'Failed', 'Needs review')";

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS households (
        id TEXT PRIMARY KEY,
        server_id TEXT UNIQUE,
        house_name TEXT NOT NULL,
        building_number TEXT NOT NULL,
        village_or_ward TEXT NOT NULL,
        primary_facility_id TEXT,
        consent_recorded_at TEXT,
        head_person_id TEXT,
        sync_state TEXT NOT NULL DEFAULT 'Draft' CHECK (${SYNC_STATE_CHECK}),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS people (
        id TEXT PRIMARY KEY,
        server_id TEXT UNIQUE,
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        full_name TEXT NOT NULL,
        date_of_birth TEXT NOT NULL,
        sex TEXT NOT NULL,
        relationship_to_head TEXT NOT NULL,
        blood_group TEXT NOT NULL,
        phone TEXT,
        email TEXT,
        email_verified_at TEXT,
        is_pregnant INTEGER CHECK (is_pregnant IS NULL OR is_pregnant IN (0, 1)),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deceased', 'moved')),
        status_date TEXT,
        visible_to_head INTEGER NOT NULL DEFAULT 1 CHECK (visible_to_head IN (0, 1)),
        notes_for_doctor TEXT,
        sync_state TEXT NOT NULL DEFAULT 'Draft' CHECK (${SYNC_STATE_CHECK}),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS visits (
        id TEXT PRIMARY KEY,
        server_id TEXT UNIQUE,
        household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
        worker_id TEXT,
        facility_id TEXT,
        visited_at TEXT NOT NULL,
        notes TEXT,
        sync_state TEXT NOT NULL DEFAULT 'Draft' CHECK (${SYNC_STATE_CHECK}),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS encounters (
        id TEXT PRIMARY KEY,
        server_id TEXT UNIQUE,
        visit_id TEXT NOT NULL REFERENCES visits(id) ON DELETE RESTRICT,
        person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
        symptoms_text TEXT,
        medicine_changes TEXT,
        referral_flag INTEGER NOT NULL DEFAULT 0 CHECK (referral_flag IN (0, 1)),
        follow_up_date TEXT,
        sync_state TEXT NOT NULL DEFAULT 'Draft' CHECK (${SYNC_STATE_CHECK}),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (visit_id, person_id)
      )`,
      `CREATE TABLE IF NOT EXISTS observations (
        id TEXT PRIMARY KEY,
        server_id TEXT UNIQUE,
        encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE RESTRICT,
        type TEXT NOT NULL CHECK (type IN ('pulse', 'spo2', 'temperature', 'glucose', 'muac', 'blood_pressure')),
        value REAL NOT NULL,
        value_secondary REAL,
        unit TEXT NOT NULL,
        glucose_context TEXT CHECK (glucose_context IS NULL OR glucose_context IN ('fasting', 'random', 'post_meal')),
        measured_at TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('device', 'manual')),
        device_id TEXT,
        client_id TEXT NOT NULL UNIQUE,
        amends_id TEXT REFERENCES observations(id) ON DELETE RESTRICT,
        sync_state TEXT NOT NULL DEFAULT 'Draft' CHECK (${SYNC_STATE_CHECK}),
        created_at TEXT NOT NULL,
        CHECK ((type = 'glucose' AND glucose_context IS NOT NULL) OR (type <> 'glucose' AND glucose_context IS NULL)),
        CHECK ((type = 'blood_pressure' AND value_secondary IS NOT NULL) OR (type <> 'blood_pressure' AND value_secondary IS NULL)),
        CHECK ((source = 'device' AND device_id IS NOT NULL) OR (source = 'manual' AND device_id IS NULL))
      )`,
      `CREATE TABLE IF NOT EXISTS sync_queue (
        local_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('household', 'person', 'visit', 'encounter', 'observation')),
        operation TEXT NOT NULL CHECK (operation IN ('create', 'update')),
        payload_json TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('Draft', 'Queued', 'Syncing', 'Synced', 'Failed', 'Needs review')),
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        server_id TEXT,
        retry_at INTEGER,
        failure TEXT CHECK (failure IS NULL OR failure IN ('network', 'server', 'parent_pending', 'rejected', 'conflict')),
        client_timestamp TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 2,
    statements: [
      `ALTER TABLE sync_queue ADD COLUMN server_received_at TEXT`,
      `CREATE INDEX IF NOT EXISTS ix_people_household_id ON people(household_id)`,
      `CREATE INDEX IF NOT EXISTS ix_visits_household_id ON visits(household_id)`,
      `CREATE INDEX IF NOT EXISTS ix_encounters_visit_id ON encounters(visit_id)`,
      `CREATE INDEX IF NOT EXISTS ix_observations_encounter_id ON observations(encounter_id)`,
      `CREATE INDEX IF NOT EXISTS ix_observations_amends_id ON observations(amends_id)`,
      `CREATE INDEX IF NOT EXISTS ix_sync_queue_state_retry_at ON sync_queue(state, retry_at)`,
    ],
  },
];

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export async function getSchemaVersion(db: SqlExecutor): Promise<number> {
  const rows = await db.query<{ version: number | null }>(
    `SELECT MAX(version) AS version FROM schema_migrations`,
  );
  const value = rows[0]?.version;
  return typeof value === "number" ? value : 0;
}

export async function runMigrations(
  db: SqlExecutor,
  migrations: Migration[] = MIGRATIONS,
  now: () => string = () => new Date().toISOString(),
): Promise<number> {
  await db.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )`,
  );

  const ordered = [...migrations].sort((a, b) => a.version - b.version);
  let current = await getSchemaVersion(db);

  for (const migration of ordered) {
    if (migration.version <= current) continue;
    await db.beginTransaction();
    try {
      for (const statement of migration.statements) {
        await db.execute(statement, true);
      }
      await db.run(
        `INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`,
        [migration.version, now()],
        true,
      );
      await db.commitTransaction();
      current = migration.version;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  return current;
}
