// Simple test function (ESM)
export default async function handler(req, res) {
    const origin = req.headers?.origin;
    const allowedOrigins = [
        'https://shape-keeper.vercel.app',
        'http://localhost:3000',
        'http://localhost:5173',
    ];
    const corsOrigin = allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Vary', 'Origin');
    res.status(200).json({ ok: true, message: 'API works', timestamp: new Date().toISOString() });
}
