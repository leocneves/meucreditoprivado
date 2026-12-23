const INTERNAL_ONLY_PATHS = new Set([
  '/data/b3_trades_summary.csv',
  '/data/seo_hubs_manifest.json',
]);

const SEARCH_BOT_RE = /\b(googlebot|google-inspectiontool|bingbot)\b/i;

const BLOCKED_UA_TOKENS = [
  'python',
  'curl',
  'wget',
  'scrapy',
  'httpie',
  'aiohttp',
  'httpx',
  'urllib',
  'requests',
  'go-http-client',
  'java/',
  'okhttp',
  'node-fetch',
  'undici',
  'axios',
  'libwww',
  'lwp-',
  'php/',
  'ruby',
  'perl',
  'powershell',
  'postman',
  'insomnia',
  'headlesschrome',
  'phantomjs',
  'playwright',
  'puppeteer',
  'selenium',
  'webdriver',
  'bytespider',
  'ccbot',
  'ahrefsbot',
  'semrushbot',
  'mj12bot',
  'dotbot',
  'petalbot',
  'barkrowler',
  'dataforseo',
  'screaming frog',
  'httrack',
  'zgrab',
  'masscan',
  'gptbot',
  'claudebot',
  'perplexitybot',
  'oai-searchbot',
  'shap-user',
];

const ALLOWED_REFERER_PREFIXES = [
  'https://fixdatabrasil.com.br/',
  'https://www.fixdatabrasil.com.br/',
  'https://fixdata.netlify.app/',
  'https://meucreditoprivado.netlify.app/',
  'http://localhost',
  'http://127.0.0.1',
];

const isAllowedReferer = (referer: string): boolean => {
  if (!referer) return false;
  if (ALLOWED_REFERER_PREFIXES.some((p) => referer.startsWith(p))) return true;
  try {
    const u = new URL(referer);
    return u.hostname.endsWith('.netlify.app');
  } catch {
    return false;
  }
};

const getSignedUrlSecret = (): string => {
  try {
    const nEnv = (globalThis as any).Netlify?.env?.get?.('FIXDATA_SIGNED_URL_SECRET');
    if (nEnv) return String(nEnv).trim();
  } catch {}
  try {
    const dEnv = (globalThis as any).Deno?.env?.get?.('FIXDATA_SIGNED_URL_SECRET');
    if (dEnv) return String(dEnv).trim();
  } catch {}
  return '';
};

const timingSafeEqualHex = (a: string, b: string): boolean => {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

const verifySignedUrl = async (path: string, expRaw: string, sigHex: string): Promise<boolean> => {
  const secret = getSignedUrlSecret();
  if (!secret) return false;
  if (!/^\d+$/.test(expRaw) || !/^[a-f0-9]{64}$/i.test(sigHex)) return false;

  const exp = Number(expRaw);
  const nowSec = Math.floor(Date.now() / 1000);
  if (exp < nowSec || exp > nowSec + 300) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(`${path}:${expRaw}`));
  const expectedHex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return timingSafeEqualHex(expectedHex, sigHex.toLowerCase());
};

const blockResponse = (reason: string, path: string, ua: string, context: any): Response => {
  console.log(
    JSON.stringify({
      event: 'data_bot_blocked',
      reason,
      path,
      country: context?.geo?.country?.code ?? null,
      ip: context?.ip ?? null,
      ua: ua.slice(0, 120),
    })
  );
  return new Response(
    JSON.stringify({
      error: 'Acesso direto ao arquivo bruto não permitido. Utilize o portal fixdatabrasil.com.br.',
    }),
    {
      status: 403,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-store',
      },
    }
  );
};

export default async (request: Request, context: any): Promise<Response> => {
  if (request.method === 'OPTIONS') {
    return context.next();
  }

  const url = new URL(request.url);
  const path = url.pathname;
  const ua = request.headers.get('user-agent') || '';
  const uaLow = ua.toLowerCase();

  // 1. Arquivos internos de build nunca consumidos pelo frontend
  if (INTERNAL_ONLY_PATHS.has(path)) {
    return blockResponse('internal_only_file', path, ua, context);
  }

  // 1b. URLs assinadas geradas pela API autenticada (/api/v1/*)
  const expParam = url.searchParams.get('exp');
  const sigParam = url.searchParams.get('sig');
  if (expParam && sigParam) {
    const validSig = await verifySignedUrl(path, expParam, sigParam);
    if (!validSig) {
      console.log(
        JSON.stringify({
          event: 'data_signed_url_invalid',
          path,
          country: context?.geo?.country?.code ?? null,
          ip: context?.ip ?? null,
        })
      );
      return new Response(
        JSON.stringify({
          error: 'Assinatura expirada ou inválida. Solicite um novo link via /api/v1/.',
        }),
        {
          status: 403,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-Robots-Tag': 'noindex, nofollow',
            'Cache-Control': 'no-store',
          },
        }
      );
    }
    const resp = await context.next();
    const out = new Response(resp.body, resp);
    out.headers.set('X-Robots-Tag', 'noindex, nofollow');
    out.headers.set('Cache-Control', 'private, no-store');
    return out;
  }

  // 2. Exceção de SEO para renderização JS por buscadores oficiais
  if (SEARCH_BOT_RE.test(ua)) {
    const resp = await context.next();
    const out = new Response(resp.body, resp);
    out.headers.set('X-Robots-Tag', 'noindex, nofollow');
    out.headers.set('Vary', 'User-Agent, X-FixData-Client, Sec-Fetch-Site, Referer');
    return out;
  }

  // 3. Bloqueio de scripts, HTTP clients e crawlers
  if (!ua.trim()) {
    return blockResponse('empty_user_agent', path, ua, context);
  }
  if (BLOCKED_UA_TOKENS.some((tok) => uaLow.includes(tok))) {
    return blockResponse('blocked_user_agent', path, ua, context);
  }

  // 4. Bloqueio de navegação direta por URL ou cross-site
  const secMode = (request.headers.get('sec-fetch-mode') || '').toLowerCase();
  const secDest = (request.headers.get('sec-fetch-dest') || '').toLowerCase();
  const secSite = (request.headers.get('sec-fetch-site') || '').toLowerCase();
  const referer = request.headers.get('referer') || '';
  const clientHeader = request.headers.get('x-fixdata-client') || '';

  if (secMode === 'navigate' || secDest === 'document') {
    return blockResponse('direct_navigation', path, ua, context);
  }
  if (secSite && secSite !== 'same-origin') {
    return blockResponse(`cross_site_${secSite}`, path, ua, context);
  }

  // 5. Exigir origem legítima do app web
  const hasOriginSignal = secSite === 'same-origin' || isAllowedReferer(referer);
  if (clientHeader !== 'web-app' || !hasOriginSignal) {
    return blockResponse('missing_client_guard', path, ua, context);
  }

  const resp = await context.next();
  const out = new Response(resp.body, resp);
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  out.headers.set('Vary', 'X-FixData-Client, Sec-Fetch-Site, Referer');
  return out;
};
