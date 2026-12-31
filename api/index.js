// Vercel serverless entry: /api/* requests are rewritten here (see vercel.json) and handled by the Express app.
const app = require('../server/server.js');
module.exports = (req, res) => {
  // A Vercel rewrite can deliver either the original path or the rewritten destination (/api/index...).
  if (req.url === '/api/index' || req.url.startsWith('/api/index/') || req.url.startsWith('/api/index?')) {
    req.url = '/api' + req.url.slice('/api/index'.length);
  }
  return app(req, res);
};
