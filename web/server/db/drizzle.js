import { drizzle as drizzleNodePostgres } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { getDb } from './index.js';
import * as schema from './drizzle-schema.js';

let ormPromise = null;

export async function getOrm() {
  if (!ormPromise) {
    ormPromise = (async () => {
      const client = await getDb();
      return client.kind === 'postgres'
        ? drizzleNodePostgres(client.driver, { schema })
        : drizzlePglite(client.driver, { schema });
    })();
  }
  return ormPromise;
}

export { schema };
