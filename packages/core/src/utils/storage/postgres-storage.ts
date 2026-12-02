import { Readable } from 'node:stream';

import { type Nullable } from '@silverhand/essentials';
import { sql } from '@silverhand/slonik';

import { EnvSet } from '#src/env-set/index.js';

import type {
  DownloadFile,
  GetFileProperties,
  IsFileExisted,
  Storage,
  UploadFile,
} from './types.js';

/** The largest file the `stored_assets` table accepts, mirrored by its check constraint. */
export const maxPostgresStorageFileSize = 256 * 1024;

/** The path under `/api` Core serves the stored files on, see `koaServeStoredAssets()`. */
export const storedAssetsPath = '/stored-assets';

type StoredAsset = {
  contentType: string | undefined;
  // eslint-disable-next-line @typescript-eslint/ban-types -- `bytea` comes back as a Buffer
  data: Buffer;
};

const table = sql.identifier(['stored_assets']);

/** Each segment is encoded on its own: the key is a path, and its last segment a user's file name. */
const encodeObjectKey = (objectKey: string) =>
  objectKey
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

/**
 * Find a stored file. The table is global, so the query goes through the shared admin pool and is
 * not bound to a tenant; the object key carries the tenant ID.
 */
export const findStoredAsset = async (objectKey: string): Promise<StoredAsset | undefined> => {
  const pool = await EnvSet.sharedPool;
  const row = await pool.maybeOne<{
    contentType: Nullable<string>;
    // eslint-disable-next-line @typescript-eslint/ban-types -- `bytea` comes back as a Buffer
    data: Buffer;
  }>(sql`
    select content_type as "contentType", data
    from ${table}
    where object_key = ${objectKey}
  `);

  return row ? { contentType: row.contentType ?? undefined, data: row.data } : undefined;
};

const downloadFile: DownloadFile = async (objectKey, offset, count) => {
  const asset = await findStoredAsset(objectKey);

  if (!asset) {
    throw new Error(`The file ${objectKey} does not exist`);
  }

  const start = offset ?? 0;
  const body = asset.data.subarray(start, count === undefined ? undefined : start + count);

  return {
    contentLength: body.byteLength,
    contentType: asset.contentType,
    // An array, so the buffer is emitted as one chunk
    readableStreamBody: Readable.from([body]),
  };
};

const isFileExisted: IsFileExisted = async (objectKey) => {
  const pool = await EnvSet.sharedPool;

  return pool.exists(sql`
    select 1 from ${table} where object_key = ${objectKey}
  `);
};

const getFileProperties: GetFileProperties = async (objectKey) => {
  const pool = await EnvSet.sharedPool;
  const row = await pool.maybeOne<{ contentLength: number }>(sql`
    select octet_length(data) as "contentLength"
    from ${table}
    where object_key = ${objectKey}
  `);

  return { contentLength: row?.contentLength };
};

/**
 * A storage provider that keeps the files in the Logto database. Meant for small user assets such
 * as avatars: every file is capped at {@link maxPostgresStorageFileSize} and served by Core itself
 * from `publicUrl`.
 */
export const buildPostgresStorage = (publicUrl: string) => {
  const baseUrl = publicUrl.replace(/\/+$/, '');

  const uploadFile: UploadFile = async (data, objectKey, { contentType } = {}) => {
    if (data.byteLength > maxPostgresStorageFileSize) {
      throw new Error(`The file exceeds the ${maxPostgresStorageFileSize} bytes limit`);
    }

    const pool = await EnvSet.sharedPool;
    await pool.query(sql`
      insert into ${table} (object_key, content_type, data)
      values (${objectKey}, ${contentType ?? null}, ${sql.binary(Buffer.from(data))})
      on conflict (object_key) do update
        set content_type = excluded.content_type, data = excluded.data
    `);

    return { url: `${baseUrl}/${encodeObjectKey(objectKey)}` };
  };

  return { uploadFile, downloadFile, isFileExisted, getFileProperties } satisfies Storage;
};
