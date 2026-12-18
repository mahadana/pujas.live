"use strict";

/**
 * `noReplaceUpload` policy.
 *
 * `POST /upload?id=<fileId>` replaces an existing file: the old objects are
 * deleted from storage and the file record is reused. Strapi 3 has no
 * ownership check, so any registered user (who may upload) could replace or
 * break somebody else's image. Only the admin panel needs this.
 */

module.exports = async (ctx, next) => {
  if (ctx.query?.id && !ctx.state?.isAuthenticatedAdmin) {
    throw strapi.errors.forbidden("Replacing files is not allowed");
  }
  return await next();
};
