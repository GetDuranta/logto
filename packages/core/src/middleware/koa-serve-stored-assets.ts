import { StorageProvider } from '@logto/schemas';
import { trySafe } from '@silverhand/essentials';
import type { MiddlewareType } from 'koa';
import mount from 'koa-mount';

import RequestError from '#src/errors/RequestError/index.js';
import SystemContext from '#src/tenants/SystemContext.js';
import assertThat from '#src/utils/assert-that.js';
import { findStoredAsset, storedAssetsPath } from '#src/utils/storage/postgres-storage.js';

const serve: MiddlewareType = async (ctx, next) => {
  const isRead = ctx.method === 'GET' || ctx.method === 'HEAD';

  if (
    !isRead ||
    SystemContext.shared.storageProviderConfig?.provider !== StorageProvider.PostgresStorage
  ) {
    return next();
  }

  const objectKey = trySafe(() => decodeURIComponent(ctx.path.slice(1)));
  const asset = objectKey ? await findStoredAsset(objectKey) : undefined;
  assertThat(asset, new RequestError({ code: 'entity.not_found', status: 404 }));

  ctx.body = asset.data;
  ctx.type = asset.contentType ?? 'application/octet-stream';
  // Object keys are unique per upload, so a stored file never changes.
  ctx.set('Cache-Control', 'public, max-age=31536000, immutable');
  ctx.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  ctx.set('X-Content-Type-Options', 'nosniff');
  ctx.set('Cross-Origin-Resource-Policy', 'cross-origin');
};

/**
 * Serve the files of the `PostgresStorage` storage provider on `storedAssetsPath` of the APIs app, i.e.
 * `/api/stored-assets`; the rest of the path is the object key. A no-op with any other provider.
 *
 * The files are user uploads served from the origin of the sign-in pages, so they are sandboxed:
 * an SVG opened directly must not run scripts with access to that origin. They stay embeddable
 * from other origins, which is how applications show avatars.
 */
export default function koaServeStoredAssets(): MiddlewareType {
  return mount(storedAssetsPath, serve);
}
