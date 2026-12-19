import type { IncomingMessage, ServerResponse } from 'node:http';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

type AdminActionRequest =
  | { action: 'kyc_queue' }
  | { action: 'kyc_review'; userId: string; decision: 'verified' | 'rejected'; reviewNote: string }
  | { action: 'save_settings'; settingsJson: string }
  | { action: 'save_bans'; bansJson: string; hideOwnerId?: string }
  | {
      action: 'payment_decision';
      paymentId: string;
      status: string;
      bookingStatus: string;
      bookingId?: string;
    };

function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 256 * 1024) {
      throw new Error('Payload too large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function verifyAdminToken(authHeader: string | undefined): { valid: boolean; email?: string } {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { valid: false };
  }
  const token = authHeader.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return { valid: false };

  const payloadB64 = token.slice(0, dotIdx);
  const sigHex = token.slice(dotIdx + 1);
  const adminPassword = (
    process.env.PLATFORM_ADMIN_PASSWORD ||
    process.env.VITE_PLATFORM_ADMIN_PASSWORD ||
    ''
  ).trim();
  const signingSecret = (process.env.ADMIN_SESSION_SECRET || adminPassword).trim();
  if (!signingSecret) return { valid: false };

  const expectedHex = crypto
    .createHmac('sha256', signingSecret)
    .update(payloadB64)
    .digest('hex');

  const bufA = Buffer.from(sigHex.toLowerCase(), 'utf8');
  const bufB = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      email?: string;
      exp?: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) {
      return { valid: false };
    }
    return { valid: true, email: parsed.email };
  } catch {
    return { valid: false };
  }
}

function extractKycStoragePath(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const val = String(rawUrl).trim();
  if (!val || val.startsWith('data:')) return null;
  if (!val.startsWith('http://') && !val.startsWith('https://')) {
    return val.replace(/^\/+/, '');
  }
  const marker = '/kyc-documents/';
  const idx = val.indexOf(marker);
  if (idx === -1) return null;
  const after = val.slice(idx + marker.length);
  return after.split('?')[0] || null;
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const auth = verifyAdminToken(
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined
  );
  if (!auth.valid) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized admin token' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return sendJson(res, 503, {
      ok: false,
      fallbackToClient: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on server.',
    });
  }

  const sb = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = (await readJsonBody(req)) as unknown as AdminActionRequest;

    if (body.action === 'kyc_queue') {
      const { data, error } = await sb
        .from('profiles')
        .select('*')
        .neq('id', '__platform_settings__')
        .neq('id', '__banned_users__')
        .order('updated_at', { ascending: false })
        .limit(200);

      if (error) {
        return sendJson(res, 500, { ok: false, error: error.message });
      }

      const signedRows = await Promise.all(
        (data || []).map(async (row: Record<string, unknown>) => {
          const signIfPrivate = async (val?: unknown) => {
            if (!val) return undefined;
            const str = String(val);
            const path = extractKycStoragePath(str);
            if (!path) return str;
            const { data: signed } = await sb.storage
              .from('kyc-documents')
              .createSignedUrl(path, 3600);
            return signed?.signedUrl || str;
          };

          const [frontUrl, backUrl, deedUrl, selfieUrl] = await Promise.all([
            signIfPrivate(row.national_id_front_url),
            signIfPrivate(row.national_id_back_url),
            signIfPrivate(row.ownership_doc_url),
            signIfPrivate(row.selfie_photo_url),
          ]);

          return {
            ...row,
            national_id_front_url: frontUrl ?? row.national_id_front_url,
            national_id_back_url: backUrl ?? row.national_id_back_url,
            ownership_doc_url: deedUrl ?? row.ownership_doc_url,
            selfie_photo_url: selfieUrl ?? row.selfie_photo_url,
          };
        })
      );

      return sendJson(res, 200, { ok: true, rows: signedRows });
    }

    if (body.action === 'kyc_review') {
      const isApproved = body.decision === 'verified';
      const { data, error } = await sb
        .from('profiles')
        .update({
          kyc_status: body.decision,
          kyc_review_note: body.reviewNote,
          is_landlord_verified: isApproved,
          is_tenant_verified: isApproved,
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.userId)
        .select('id');

      if (error) {
        return sendJson(res, 500, { ok: false, error: error.message });
      }
      if (!data || data.length === 0) {
        return sendJson(res, 404, { ok: false, error: 'Profile not found in Supabase.' });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (body.action === 'save_settings') {
      const { error } = await sb.from('profiles').upsert(
        {
          id: '__platform_settings__',
          email: 'system.settings@meftahmisr.com',
          display_name: 'Platform Global Settings',
          phone: '01000000000',
          role: 'tenant',
          ownership_doc_url: body.settingsJson,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      if (error) return sendJson(res, 500, { ok: false, error: error.message });
      return sendJson(res, 200, { ok: true });
    }

    if (body.action === 'save_bans') {
      const { error } = await sb.from('profiles').upsert(
        {
          id: '__banned_users__',
          email: 'system.bans@meftahmisr.com',
          display_name: 'Platform Banned Users',
          phone: '01000000001',
          role: 'tenant',
          ownership_doc_url: body.bansJson,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      if (error) return sendJson(res, 500, { ok: false, error: error.message });

      if (body.hideOwnerId) {
        await sb
          .from('apartments')
          .update({ verification_status: 'rejected', updated_at: new Date().toISOString() })
          .eq('owner_id', body.hideOwnerId);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (body.action === 'payment_decision') {
      const { error } = await sb
        .from('payments')
        .update({
          status: body.status,
          booking_status: body.bookingStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.paymentId);
      if (error) return sendJson(res, 500, { ok: false, error: error.message });

      if (body.bookingId) {
        await sb
          .from('bookings')
          .update({
            status: body.bookingStatus === 'pending_verification' ? 'awaiting_payment' : body.bookingStatus,
            updated_at: new Date().toISOString(),
          })
          .eq('id', body.bookingId);
      }
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 400, { ok: false, error: 'Unsupported admin action' });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Admin action failed',
    });
  }
}
