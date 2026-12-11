declare global {
  interface Window {
    dataLayer?: Array<Record<string, any> | any[]>;
    gtag?: (...args: any[]) => void;
  }
}

/**
 * Dispara o evento de conversão de login para o Google Tag Manager / Google Ads
 * apenas quando o usuário conclui explicitamente a autenticação com o Google.
 */
export function trackGoogleLoginConversion(origin = 'geral'): void {
  if (typeof window === 'undefined') return;
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: 'user_logged_in',
      login_method: 'google',
      login_origin: origin,
    });

    if (typeof window.gtag === 'function') {
      window.gtag('event', 'login', {
        method: 'google',
        login_origin: origin,
      });
    }
  } catch (_) {}
}
