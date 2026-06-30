const DEFAULT_PAAPI_HOST = 'webservices.amazon.co.jp';
const DEFAULT_PAAPI_REGION = 'us-west-2';
const DEFAULT_PAAPI_ENDPOINT = 'https://webservices.amazon.co.jp/paapi5/getitems';
const DEFAULT_MARKETPLACE = 'www.amazon.co.jp';
const PAAPI_TARGET = 'com.amazon.paapi5.v1.ProductAdvertisingAPIv1.GetItems';
const MAX_ITEMS = 10;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return jsonResponse({ ok: true });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ status: 'ok' });
    }

    if (
      (request.method === 'GET' || request.method === 'POST') &&
      url.pathname === '/api/recommendations'
    ) {
      return handleRecommendations(request, env);
    }

    return jsonResponse({ error: 'not_found' }, 404);
  },
};

async function handleRecommendations(request, env) {
  try {
    validateRequiredEnv(env);

    const count = await parseRequestedCount(request);
    const recommendations = await fetchRecommendations(env.RECOMMENDED_ITEMS_URL);
    const selected = recommendations.slice(0, Math.min(count, recommendations.length));

    if (selected.length === 0) {
      return jsonResponse({ items: [] });
    }

    const paapiResult = await callPaapi(
      selected.map((item) => item.asin),
      env,
    );
    const byAsin = new Map(selected.map((item) => [item.asin, item.comment ?? '']));
    const merged = paapiResult.map((item) => ({
      asin: item.asin,
      title: item.title,
      price: item.price,
      image_url: item.image_url,
      comment: byAsin.get(item.asin) ?? '',
    }));

    return jsonResponse({ items: merged });
  } catch (error) {
    console.error('Failed to handle recommendation request', error);

    const status = Number.isInteger(error.status) ? error.status : 500;
    const message = error.message || 'internal_server_error';
    return jsonResponse({ error: message }, status);
  }
}

function validateRequiredEnv(env) {
  const required = [
    'PAAPI_ACCESS_KEY',
    'PAAPI_SECRET_KEY',
    'PAAPI_PARTNER_TAG',
    'RECOMMENDED_ITEMS_URL',
  ];

  for (const key of required) {
    if (!env[key]) {
      const err = new Error(`missing_env_${key.toLowerCase()}`);
      err.status = 500;
      throw err;
    }
  }
}

async function parseRequestedCount(request) {
  const url = new URL(request.url);
  const queryCount = url.searchParams.get('count');

  let bodyCount;
  if (request.method === 'POST') {
    const bodyText = await request.text();
    if (bodyText.trim().length > 0) {
      let body;
      try {
        body = JSON.parse(bodyText);
      } catch {
        const err = new Error('invalid_json_body');
        err.status = 400;
        throw err;
      }

      bodyCount = body?.count;
    }
  }

  const rawCount = bodyCount ?? queryCount ?? MAX_ITEMS;
  const count = Number(rawCount);

  if (!Number.isInteger(count) || count < 1 || count > MAX_ITEMS) {
    const err = new Error(`invalid_count_1_to_${MAX_ITEMS}`);
    err.status = 400;
    throw err;
  }

  return count;
}

async function fetchRecommendations(url) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
    },
  });

  if (!response.ok) {
    const err = new Error('failed_to_fetch_recommended_items');
    err.status = 502;
    throw err;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    const err = new Error('invalid_recommended_items_json');
    err.status = 500;
    throw err;
  }

  const items = payload?.recommended_items;
  if (!Array.isArray(items)) {
    const err = new Error('invalid_recommended_items_format');
    err.status = 500;
    throw err;
  }

  const valid = items
    .map((item) => ({
      asin: String(item?.asin ?? '').trim(),
      comment: String(item?.comment ?? '').trim(),
    }))
    .filter((item) => /^[A-Z0-9]{10}$/.test(item.asin));

  if (valid.length === 0) {
    const err = new Error('no_valid_recommended_items');
    err.status = 500;
    throw err;
  }

  return valid;
}

async function callPaapi(asins, env) {
  const endpoint = env.PAAPI_ENDPOINT || DEFAULT_PAAPI_ENDPOINT;
  const endpointUrl = new URL(endpoint);

  const host = env.PAAPI_HOST || endpointUrl.host || DEFAULT_PAAPI_HOST;
  const region = env.PAAPI_REGION || DEFAULT_PAAPI_REGION;
  const service = 'ProductAdvertisingAPI';
  const marketplace = env.PAAPI_MARKETPLACE || DEFAULT_MARKETPLACE;

  const requestBody = {
    ItemIds: asins,
    ItemIdType: 'ASIN',
    Resources: [
      'Images.Primary.Small',
      'Images.Primary.Medium',
      'Images.Primary.Large',
      'ItemInfo.Title',
      'Offers.Listings.Price',
    ],
    PartnerTag: env.PAAPI_PARTNER_TAG,
    PartnerType: 'Associates',
    Marketplace: marketplace,
  };

  const bodyString = JSON.stringify(requestBody);
  const now = new Date();
  const amzDate = toAmzDate(now);
  const shortDate = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(bodyString);

  const canonicalUri = endpointUrl.pathname || '/paapi5/getitems';
  const canonicalQuery = endpointUrl.searchParams.toString();

  const canonicalHeaders = [
    ['content-encoding', 'amz-1.0'],
    ['content-type', 'application/json; charset=utf-8'],
    ['host', host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate],
    ['x-amz-target', PAAPI_TARGET],
  ];

  const signedHeaders = canonicalHeaders.map(([name]) => name).join(';');
  const canonicalHeaderString = canonicalHeaders
    .map(([name, value]) => `${name}:${value}\n`)
    .join('');

  const canonicalRequest = [
    'POST',
    canonicalUri,
    canonicalQuery,
    canonicalHeaderString,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${shortDate}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await getSignatureKey(env.PAAPI_SECRET_KEY, shortDate, region, service);
  const signature = toHex(await hmac(signingKey, stringToSign));

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${env.PAAPI_ACCESS_KEY}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-encoding': 'amz-1.0',
      'content-type': 'application/json; charset=utf-8',
      host: host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      'x-amz-target': PAAPI_TARGET,
      authorization: authorization,
    },
    body: bodyString,
  });

  let json;
  try {
    json = await response.json();
  } catch {
    const err = new Error('invalid_paapi_response');
    err.status = 502;
    throw err;
  }

  if (!response.ok || json?.Errors?.length) {
    const err = new Error('paapi_request_failed');
    err.status = 502;
    err.cause = json?.Errors ?? json;
    console.error('PAAPI error', err.cause);
    throw err;
  }

  const items = json?.ItemsResult?.Items;
  if (!Array.isArray(items)) {
    const err = new Error('invalid_paapi_items_format');
    err.status = 502;
    throw err;
  }

  return items.map((item) => ({
    asin: item?.ASIN ?? '',
    title: item?.ItemInfo?.Title?.DisplayValue ?? '',
    price: extractPrice(item),
    image_url: extractImageUrl(item),
  }));
}

function extractPrice(item) {
  const price = item?.Offers?.Listings?.[0]?.Price;
  if (!price) {
    return '';
  }

  if (price.Amount !== undefined && price.Amount !== null) {
    return String(price.Amount);
  }

  if (price.DisplayAmount) {
    return String(price.DisplayAmount);
  }

  return '';
}

function extractImageUrl(item) {
  return (
    item?.Images?.Primary?.Medium?.URL ||
    item?.Images?.Primary?.Large?.URL ||
    item?.Images?.Primary?.Small?.URL ||
    ''
  );
}

function toAmzDate(date) {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

async function sha256Hex(input) {
  const data = textEncoder.encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return toHex(new Uint8Array(hash));
}

async function hmac(key, data) {
  const keyData = key instanceof Uint8Array ? key : textEncoder.encode(key);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const signature = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(data));
  return new Uint8Array(signature);
}

async function getSignatureKey(secret, dateStamp, regionName, serviceName) {
  const kDate = await hmac(`AWS4${secret}`, dateStamp);
  const kRegion = await hmac(kDate, regionName);
  const kService = await hmac(kRegion, serviceName);
  return hmac(kService, 'aws4_request');
}

function toHex(bytes) {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type',
    },
  });
}

const textEncoder = new TextEncoder();
