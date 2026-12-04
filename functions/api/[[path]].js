// Cloudflare Pages Functions entry: every /api/* request is handled by the Hono app in src/index.js
import app from '../../src/index.js';
export const onRequest = (ctx) => app.fetch(ctx.request, ctx.env, ctx);
