// Demo HTTP inventory. Keep the few public operations explicitly separate from private routes.
const operations = [
  ['GET', '/health/ready', 'Check readiness'],
  ['GET', '/catalog', 'Read the demo geography and product codes'],
  [
    'GET',
    '/prices',
    'Read trade observations in INR per quintal',
    'product! village date market history',
  ],
  ['GET', '/summary', 'Read village totals in quintals', 'village! product! date'],
  ['GET', '/auth/session', 'Restore the active browser session or return null'],
  ['POST', '/auth/challenges', 'Choose a test identity', 'account!'],
  [
    'POST',
    '/auth/verify',
    'Verify a one-time demo challenge and issue a session',
    'challengeId! code! accepted!',
  ],
  ['POST', '/demo/reset', 'Reset the entire local demo database', 'confirm!'],
  ['GET', '/me', 'Read profile, grants and CSRF token'],
  ['POST', '/auth/logout', 'Revoke the current session'],
  [
    'POST',
    '/consents',
    'Verify single-use assisted publishing permission',
    'village! owner! code! approved!',
  ],
  ['GET', '/consents/assistance', 'Read the farmer assistance preference'],
  [
    'PATCH',
    '/consents/assistance',
    'Change the preference and invalidate unused proof if disabled',
    'allowed!',
  ],
  ['GET', '/listings', 'Read own or anonymised open listings', 'village product day limit cursor'],
  ['GET', '/listings/{id}', 'Read an authorised lot'],
  [
    'POST',
    '/listings',
    'Publish produce',
    'village! product! day! quantity! unit! expiresAt rateInrPerQ notes consentId',
  ],
  [
    'PATCH',
    '/listings/{id}',
    'Edit or withdraw an owned lot',
    'quantity unit expiresAt rateInrPerQ notes state reason',
  ],
  ['GET', '/requests', 'Read own demand', 'village product day limit cursor'],
  ['GET', '/requests/{id}', 'Read an owned request'],
  [
    'POST',
    '/requests',
    'Create verified buyer demand',
    'village! product! day! quantity! unit! expiresAt rateInrPerQ',
  ],
  [
    'PATCH',
    '/requests/{id}',
    'Change or withdraw demand',
    'quantity unit rateInrPerQ expiresAt state reason',
  ],
  ['GET', '/offers', 'Read private quotes', 'listingId state limit cursor'],
  [
    'POST',
    '/offers',
    'Quote or replace own quote on a lot',
    'listingId! requestId! quantity! unit! rateInrPerQ! pickup! expiresAt!',
  ],
  ['PATCH', '/offers/{id}', 'Decline or withdraw an open quote', 'state!'],
  ['POST', '/compare', 'Compare seller proceeds without committing a sale', 'offerId! costs'],
  ['GET', '/sales', 'Read farmer-reported sales', 'limit cursor'],
  ['POST', '/sales', 'Commit one farmer-reported sale', 'offerId! quantity! unit! rateInrPerQ! soldAt'],
  ['GET', '/reviews', 'Read assigned or submitted cases', 'village limit cursor'],
  ['POST', '/reviews', 'Submit a flag or sale correction', 'kind! target! reason!'],
  ['PATCH', '/reviews/{id}', 'Decide a review in the assigned village', 'decision! reason!'],
  ['GET', '/gp/reports', 'Calculate a village report', 'village! product start end benchmark'],
  ['POST', '/exports', 'Create an aggregate file for ten minutes', 'filters! format!'],
  ['GET', '/exports/{id}', 'Download an authorised JSON or CSV file'],
  ['GET', '/admin', 'Inspect feeds, batches, mappings and grants'],
  ['PATCH', '/admin/grants/{id}', 'Grant or revoke a village role', 'active! reason!'],
  ['PATCH', '/admin/feeds/{id}', 'Simulate a delay or reconnect', 'status!'],
  ['POST', '/admin/mappings', 'Approve a source mapping', 'market! product! external! unit!'],
  ['POST', '/imports', 'Validate JSON price rows or replay a batch ID', 'market rows replay'],
  ['GET', '/imports/{id}', 'Inspect a validated batch'],
  ['POST', '/imports/{id}/publish', 'Publish accepted rows from a reviewed batch'],
  ['GET', '/audit', 'Read redacted event history', 'actor action village limit cursor'],
]
const paths: Record<string, Record<string, unknown>> = {}
for (const [method, path, summary, fields = ''] of operations) {
  const read = method === 'GET',
    guest =
      (path.startsWith('/auth/') && path !== '/auth/logout') ||
      ['/demo/reset', '/catalog', '/prices', '/summary', '/health/ready'].includes(path)
  const create =
    method === 'POST' && !['/auth/verify', '/auth/logout', '/demo/reset', '/compare'].includes(path)
  const parameters: object[] = []
  function param(name: string, where: string, required = true) {
    parameters.push({ name, in: where, required, schema: { type: 'string' } })
  }
  if (path.includes('{id}')) param('id', 'path')
  if (!guest && !read) param('X-CSRF-Token', 'header')
  if (path === '/demo/reset') param('X-Shivar-Demo', 'header')
  if (create && !guest) param('Idempotency-Key', 'header')
  if (method === 'PATCH') param('If-Match', 'header')
  const required: string[] = [],
    properties: Record<string, object> = {}
  for (const field of fields.split(' ').filter(Boolean)) {
    const key = field.replace('!', '')
    if (read) {
      param(key, 'query', field.endsWith('!'))
      continue
    }
    properties[key] = ['accepted', 'confirm', 'active', 'approved', 'allowed'].includes(key)
      ? { type: 'boolean' }
      : key === 'rows'
        ? { type: 'array', items: { type: 'object' } }
        : ['filters', 'costs'].includes(key)
          ? { type: 'object' }
          : { type: 'string' }
    if (field.endsWith('!')) required.push(key)
  }
  const status = path === '/auth/logout' ? 204 : create ? 201 : 200
  paths[path] ??= {}
  paths[path][method.toLowerCase()] = {
    summary,
    parameters,
    security: guest ? [] : [{ session: [] }],
    ...(!read && {
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: { type: 'object', properties, ...(required.length && { required }) },
          },
        },
      },
    }),
    responses: {
      [status]: {
        description:
          status === 204
            ? 'Signed out'
            : path === '/exports/{id}'
              ? 'Report attachment'
              : 'JSON result with data and meta',
      },
      default: { description: 'JSON error with code, requestId and optional field' },
    },
  }
}
export const contract = {
  openapi: '3.1.0',
  info: {
    title: 'Shivar demo',
    version: '1.0.0',
    description:
      'Use fictional accounts only. Quantities and INR rates are decimal strings. Timestamps use IST (+05:30). Send quoted integer versions in If-Match. Set X-Shivar-Demo to reset only for an intentional full reset.',
  },
  servers: [{ url: '/api/v1' }],
  components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'shivar_sid' } } },
  paths,
}
