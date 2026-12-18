import * as login from '../functions/api/login.js';
import * as projects from '../functions/api/projects.js';
import * as upload from '../functions/api/upload.js';

const routes = { '/api/login': login, '/api/projects': projects, '/api/upload': upload };

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname.replace(/\/$/, '');
    const mod = routes[path];
    if (!mod) return env.ASSETS.fetch(request);
    const m = request.method;
    const handler = mod['onRequest' + m[0] + m.slice(1).toLowerCase()]; // GET -> onRequestGet
    return handler ? handler({ request, env, ctx }) : new Response('Method Not Allowed', { status: 405 });
  },
};
