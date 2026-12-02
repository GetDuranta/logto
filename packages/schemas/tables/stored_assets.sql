/** The files of the `PostgresStorage` storage provider. A global table like `systems`, object keys start with the tenant ID. */
create table stored_assets (
  object_key varchar(1024) not null,
  content_type varchar(128),
  data bytea not null,
  created_at timestamptz not null default(now()),
  primary key (object_key),
  constraint stored_assets__data_size
    check (octet_length(data) <= 262144)
);

/* no_after_each */
