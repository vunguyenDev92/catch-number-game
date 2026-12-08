const roomServer = 'https://catch-number-arena-vuchinsu.trantran972.chatgpt.site';
const allowedPaths = new Set(['create', 'join', 'sync', 'ready', 'start', 'leave', 'attack', 'pickup']);

export default async function handler(request, response) {
  const path = new URL(request.url, 'https://catch-number-game.vercel.app').pathname.slice('/api/'.length);
  if (request.method !== 'POST' || !allowedPaths.has(path)) {
    return response.status(404).json({ error: 'Không tìm thấy API.' });
  }
  try {
    const upstream = await fetch(`${roomServer}/api/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request.body ?? {}),
    });
    response.status(upstream.status);
    response.setHeader('content-type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    return response.send(await upstream.text());
  } catch (error) {
    console.error('Room server request failed', error);
    return response.status(502).json({ error: 'Máy chủ phòng chơi chưa phản hồi.' });
  }
}
