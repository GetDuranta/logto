import { sql } from '@silverhand/slonik';

import type { AlterationScript } from '../lib/types/alteration.js';

/**
 * Add the table behind the `PostgresStorage` storage provider, which keeps user assets such as
 * avatars in the database. A global table like `systems`: no tenant column, no row-level security
 * and no grant to the tenant roles, since only the shared admin pool reads and writes it.
 */
const alteration: AlterationScript = {
  up: async (pool) => {
    await pool.query(sql`
      create table stored_assets (
        object_key varchar(1024) not null,
        content_type varchar(128),
        data bytea not null,
        created_at timestamptz not null default(now()),
        primary key (object_key),
        constraint stored_assets__data_size
          check (octet_length(data) <= 262144)
      );
    `);
  },
  down: async (pool) => {
    await pool.query(sql`
      drop table stored_assets;
    `);
  },
};

export default alteration;
