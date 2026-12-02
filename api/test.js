// Simple test function (ESM)
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.status(200).json({ ok: true, message: 'API works', timestamp: new Date().toISOString() });
};