import type { IncomingMessage, ServerResponse } from 'node:http';
import crypto from 'node:crypto';

function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    let body = req.body as { email?: string; password?: string } | undefined;
    if (!body || typeof body !== 'object') {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > 4096) {
          return sendJson(res, 413, { error: 'Payload too large' });
        }
        chunks.push(buf);
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      body = raw ? (JSON.parse(raw) as { email?: string; password?: string }) : {};
    }

    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');

    if (!process.env.PLATFORM_ADMIN_PASSWORD && process.env.VITE_PLATFORM_ADMIN_PASSWORD) {
      console.warn(
        '[Security Notice] VITE_PLATFORM_ADMIN_PASSWORD is deprecated. Move this secret to server-only PLATFORM_ADMIN_PASSWORD in Vercel.'
      );
    }

    const adminEmail = (
      process.env.PLATFORM_ADMIN_EMAIL ||
      process.env.VITE_PLATFORM_ADMIN_EMAIL ||
      'admin@meftahmisr.com'
    )
      .trim()
      .toLowerCase();
    const adminPassword = (
      process.env.PLATFORM_ADMIN_PASSWORD ||
      process.env.VITE_PLATFORM_ADMIN_PASSWORD ||
      ''
    ).trim();

    if (!timingSafeMatch(email, adminEmail)) {
      return sendJson(res, 200, {
        ok: false,
        isAdminEmail: false,
      });
    }

    if (!adminPassword) {
      return sendJson(res, 503, {
        ok: false,
        isAdminEmail: true,
        unconfigured: true,
        error: 'كلمة مرور الأدمن غير مضافة في متغيرات البيئة على Vercel (PLATFORM_ADMIN_PASSWORD).',
      });
    }

    if (!timingSafeMatch(password, adminPassword)) {
      return sendJson(res, 401, {
        ok: false,
        isAdminEmail: true,
        error: '⛔ بيانات دخول مالك المنصة غير صحيحة!',
      });
    }

    const signingSecret = (process.env.ADMIN_SESSION_SECRET || adminPassword).trim();
    const payloadJson = JSON.stringify({
      email: adminEmail,
      iat: Date.now(),
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });
    const payloadB64 = Buffer.from(payloadJson, 'utf8').toString('base64url');
    const sigHex = crypto
      .createHmac('sha256', signingSecret)
      .update(payloadB64)
      .digest('hex');
    const adminToken = `${payloadB64}.${sigHex}`;

    return sendJson(res, 200, {
      ok: true,
      isAdminEmail: true,
      email: adminEmail,
      adminToken,
    });
  } catch {
    return sendJson(res, 400, { ok: false, error: 'Invalid request' });
  }
}
