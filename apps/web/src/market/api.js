/* Client for the NestJS API. Same origin through the Next.js rewrite, so the session cookie stays HttpOnly. */
export class ApiFail extends Error {
  constructor(status, code, info = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.info = info;
  }
}

let csrf = '';
export const setCsrf = (t) => { csrf = t || ''; };

/** One key per form the person opens, so a double tap or a retry can never create a second record. */
export const newKey = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

export async function api(path, { method = 'GET', body, key, ver } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrf) headers['x-csrf-token'] = csrf;
  if (key) headers['idempotency-key'] = key;
  if (ver !== undefined) headers['if-match'] = `"${ver}"`;
  let res;
  try {
    res = await fetch('/api/v1' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiFail(0, 'NETWORK');
  }
  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new ApiFail(res.status, json?.error?.code ?? 'NETWORK', json?.error ?? {});
  return json;
}

/* Server error codes as [English, Marathi] */
export const ERR = {
  NETWORK: ['Could not reach the server. Nothing was changed.', 'सर्व्हरशी संपर्क झाला नाही. काहीही बदलले नाही.'],
  UNAUTHENTICATED: ['Please sign in again.', 'कृपया पुन्हा साइन इन करा.'],
  CSRF: ['Please sign in again.', 'कृपया पुन्हा साइन इन करा.'],
  CHALLENGE_EXPIRED: ['The code expired. Cancel and choose the identity again.', 'कोडची मुदत संपली. रद्द करून ओळख पुन्हा निवडा.'],
  INSUFFICIENT_QUANTITY: ['Not enough quantity is open.', 'पुरेसे प्रमाण उपलब्ध नाही.'],
  QUANTITY_ABOVE_LIMIT: ['The village limit is 500 q per listing.', 'गावाची मर्यादा प्रति नोंद ५०० क्विंटल.'],
  CONTACT_IN_NOTES: ['Remove phone numbers or emails from public notes.', 'सार्वजनिक टीपेतून फोन नंबर किंवा ईमेल काढा.'],
  EXPIRY_IN_PAST: ['Expiry must be later than now.', 'मुदत आत्तानंतरची हवी.'],
  EXPIRY_AFTER_RECORDS: ['Expiry must be after now and no later than the lot or request.', 'मुदत आत्तानंतर आणि लॉट/मागणीपेक्षा आधी हवी.'],
  OFFER_NOT_OPEN: ['This quote is closed.', 'हा दर बंद आहे.'],
  ALREADY_SOLD: ['This quote already has a sale.', 'या दरावर आधीच विक्री नोंदली आहे.'],
  BELOW_SOLD: ['Enter a positive total above the sold amount.', 'विकलेल्यापेक्षा जास्त धन एकूण भरा.'],
  NOT_OPEN: ['This record is already closed.', 'ही नोंद आधीच बंद आहे.'],
  STALE_VERSION: ['This record changed. Check the latest values and try again.', 'ही नोंद बदलली आहे. नवीन माहिती पाहून पुन्हा प्रयत्न करा.'],
  ROLE_NOT_ALLOWED: ['Your role cannot do this.', 'तुमच्या भूमिकेला हे करता येत नाही.'],
  OTHER_GP: ['You are not registered in this village. Switch to your own village.', 'तुमची या गावात नोंदणी नाही. तुमचे गाव निवडा.'],
  SAME_OPERATOR: ['A second operator must review this.', 'दुसऱ्या ऑपरेटरने तपासायला हवे.'],
  CONSENT_REQUIRED: ['The farmer must verify and agree first.', 'आधी शेतकऱ्याने पडताळणी व संमती द्यायला हवी.'],
  CONSENT_WITHDRAWN: ['The farmer must verify and agree first.', 'आधी शेतकऱ्याने पडताळणी व संमती द्यायला हवी.'],
  NOT_ELIGIBLE: ['Cannot restore: lot is no longer eligible.', 'पुन्हा दाखवता येत नाही: लॉट पात्र नाही.'],
};
export const FALLBACK = ['That did not work. Please try again.', 'हे झाले नाही. कृपया पुन्हा प्रयत्न करा.'];
