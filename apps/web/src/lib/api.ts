/* Thin client for the NestJS API. Same-origin through the Next.js rewrite, so the session cookie stays HttpOnly. */
export class ApiFail extends Error {
  constructor(public status: number, public code: string, public info: Record<string, unknown> = {}) {
    super(code);
  }
}

let csrf = '';
export const setCsrf = (t: string) => { csrf = t; };

export const newKey = () =>
  (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: unknown; key?: string; ifMatch?: number } = {},
): Promise<T> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') headers['x-csrf-token'] = csrf;
  if (opts.key) headers['idempotency-key'] = opts.key;
  if (opts.ifMatch !== undefined) headers['if-match'] = `"${opts.ifMatch}"`;
  let res: Response;
  try {
    res = await fetch('/api/v1' + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiFail(0, 'NETWORK');
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiFail(res.status, json?.error?.code ?? 'HTTP_' + res.status, json?.error ?? {});
  return json as T;
}

/* error codes → localised text (BRD API-02: stable, language-independent codes) */
export const ERR: Record<string, [string, string]> = {
  NETWORK: ['Could not reach the server. Your input is kept.', 'सर्व्हरशी संपर्क झाला नाही. तुमची माहिती जपली आहे.'],
  UNAUTHENTICATED: ['Please sign in again.', 'कृपया पुन्हा साइन इन करा.'],
  WRONG_CODE: ['That code is not right. Try 123456.', 'कोड चुकीचा आहे. 123456 वापरा.'],
  CHALLENGE_EXPIRED: ['The code expired. Send a new one.', 'कोडची मुदत संपली. नवीन कोड पाठवा.'],
  INSUFFICIENT_QUANTITY: ['Not enough quantity is open.', 'पुरेसे प्रमाण उपलब्ध नाही.'],
  INVALID_NUMBER: ['Enter a number like 12 or 12.5.', '१२ किंवा १२.५ असा अंक लिहा.'],
  TOO_MANY_DECIMALS: ['Too many decimal places.', 'दशांश स्थाने जास्त आहेत.'],
  QUANTITY_NOT_POSITIVE: ['Quantity must be more than zero.', 'प्रमाण शून्यापेक्षा जास्त हवे.'],
  QUANTITY_ABOVE_LIMIT: ['Above the village limit of 500 q.', 'गावाची ५०० क्विं मर्यादा ओलांडली.'],
  CONTACT_IN_NOTES: ['Remove phone numbers or emails from the note.', 'टीपेतून फोन नंबर किंवा ईमेल काढा.'],
  PAST_DAY: ['Choose today or a later day.', 'आज किंवा पुढचा दिवस निवडा.'],
  EXPIRY_IN_PAST: ['Expiry must be later than now.', 'मुदत आताच्या नंतर हवी.'],
  EXPIRY_AFTER_RECORDS: ['Expiry must be before the lot and request expire.', 'मुदत लॉट व मागणीच्या मुदतीपूर्वी हवी.'],
  OFFER_NOT_OPEN: ['This quote is no longer open.', 'हा दर आता उघडा नाही.'],
  ALREADY_SOLD: ['This quote already has a sale.', 'या दरावर आधीच विक्री नोंदली आहे.'],
  IDEMPOTENCY_MISMATCH: ['A different request used this key.', 'वेगळ्या विनंतीसाठी ही की वापरली गेली.'],
  STALE_VERSION: ['Someone changed this. Review the latest values.', 'हे बदलले आहे. नवीन माहिती तपासा.'],
  ROLE_NOT_ALLOWED: ['Your role cannot do this.', 'तुमच्या भूमिकेला हे करता येत नाही.'],
  OTHER_GP: ['That village is outside your grant.', 'हे गाव तुमच्या अधिकाराबाहेर आहे.'],
  SAME_OPERATOR: ['A second operator must review this application.', 'हा अर्ज दुसऱ्या ऑपरेटरने तपासावा.'],
  CONSENT_REQUIRED: ['Start an assisted session with the farmer first.', 'आधी शेतकऱ्यासोबत मदत सत्र सुरू करा.'],
  REASON_REQUIRED: ['Add a reason.', 'कारण लिहा.'],
  VALIDATION: ['Check the highlighted field.', 'दर्शवलेले क्षेत्र तपासा.'],
  NOT_FOUND: ['Not found or not visible to you.', 'सापडले नाही किंवा तुम्हाला दिसत नाही.'],
  CSRF: ['Session check failed. Reload the page.', 'सत्र तपासणी अयशस्वी. पान पुन्हा उघडा.'],
};
