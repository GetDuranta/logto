import { createMockPool, createMockQueryResult } from '@silverhand/slonik';
import Sinon from 'sinon';

import { EnvSet } from '#src/env-set/index.js';

import { buildPostgresStorage, maxPostgresStorageFileSize } from './postgres-storage.js';

const { jest } = import.meta;

const query = jest.fn(async (_sql: string, _values: readonly unknown[]) =>
  createMockQueryResult([])
);

const readBody = async (stream?: NodeJS.ReadableStream) => {
  const chunks: Uint8Array[] = [];

  for await (const chunk of stream ?? []) {
    // eslint-disable-next-line @silverhand/fp/no-mutating-methods
    chunks.push(Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString();
};

describe('postgres storage', () => {
  const storage = buildPostgresStorage('https://auth.example.com/api/stored-assets/');

  beforeAll(() => {
    Sinon.stub(EnvSet, 'sharedPool').value(Promise.resolve(createMockPool({ query })));
  });

  afterAll(() => {
    Sinon.restore();
  });

  afterEach(() => {
    query.mockClear();
  });

  it('should store the file and return its encoded public URL', async () => {
    const data = Buffer.from('avatar');

    await expect(
      storage.uploadFile(data, 'default/user/2026/12/01/abc/my photo.png', {
        contentType: 'image/png',
      })
    ).resolves.toEqual({
      url: 'https://auth.example.com/api/stored-assets/default/user/2026/12/01/abc/my%20photo.png',
    });

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, values] = query.mock.calls[0]!;
    expect(sql).toContain('insert into "stored_assets"');
    expect(values).toEqual(['default/user/2026/12/01/abc/my photo.png', 'image/png', data]);
  });

  it('should reject a file over the size limit without touching the database', async () => {
    await expect(
      storage.uploadFile(Buffer.alloc(maxPostgresStorageFileSize + 1), 'default/key')
    ).rejects.toThrow('limit');

    expect(query).not.toHaveBeenCalled();
  });

  it('should download the requested range', async () => {
    query.mockResolvedValueOnce(
      createMockQueryResult([{ contentType: 'text/plain', data: Buffer.from('0123456789') }])
    );

    const { contentLength, contentType, readableStreamBody } = await storage.downloadFile(
      'default/key',
      2,
      3
    );

    expect(contentLength).toBe(3);
    expect(contentType).toBe('text/plain');
    await expect(readBody(readableStreamBody)).resolves.toBe('234');
  });

  it('should fail to download a missing file', async () => {
    await expect(storage.downloadFile('default/missing')).rejects.toThrow('does not exist');
  });
});
