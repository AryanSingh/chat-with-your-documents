import { readFile } from 'node:fs/promises';
import pg from 'pg';

export type Sql = pg.PoolClient;

export type Db = {
  /** Runs `fn` in one transaction that can only see and write this user's rows. */
  withUser<T>(userId: string, fn: (sql: Sql) => Promise<T>): Promise<T>;
  /** For accounts, sessions and the job queue. Tenant tables look empty through it. */
  pool: pg.Pool;
  close(): Promise<void>;
};

export function connect(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 15 });
  // An idle connection dropping (database restart) must not take the process down.
  pool.on('error', (error) => console.error('database connection lost:', error.message));

  return {
    pool,
    close: () => pool.end(),
    async withUser(userId, fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // `true` scopes the setting to this transaction, so it cannot leak to the next pool user.
        await client.query(`SELECT set_config('app.user_id', $1, true)`, [userId]);
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

/** Creates the restricted role and the schema. Safe to run on every start. */
export async function migrate(adminUrl: string, appPassword: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(727274)');
    const role = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = 'app'`);
    const verb = role.rowCount ? 'ALTER' : 'CREATE';
    await client.query(
      `${verb} ROLE app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${client.escapeLiteral(appPassword)}`,
    );
    const existing = await client.query(`SELECT to_regclass('public.documents') AS found`);
    if (!existing.rows[0].found) {
      await client.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}
