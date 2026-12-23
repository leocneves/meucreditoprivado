let installed = false;

const isSameOriginDataUrl = (input: RequestInfo | URL): boolean => {
  try {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (!rawUrl) return false;
    const resolved = new URL(rawUrl, window.location.origin);
    return resolved.origin === window.location.origin && resolved.pathname.startsWith('/data/');
  } catch {
    return false;
  }
};

export const installDataFetchGuard = (): void => {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!isSameOriginDataUrl(input)) {
      return originalFetch(input, init);
    }

    const headers = new Headers(
      init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
    );
    if (!headers.has('X-FixData-Client')) {
      headers.set('X-FixData-Client', 'web-app');
    }

    if (typeof Request !== 'undefined' && input instanceof Request) {
      const nextRequest = new Request(input, { ...init, headers });
      return originalFetch(nextRequest);
    }

    return originalFetch(input, { ...init, headers });
  };
};
