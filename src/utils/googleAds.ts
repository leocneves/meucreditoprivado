declare global {
  interface Window {
    dataLayer?: Array<Record<string, any> | any[]>;
    gtag?: (...args: any[]) => void;
    gtag_report_conversion?: (url?: string) => boolean;
  }
}

const GOOGLE_ADS_LOGIN_SEND_TO = 'AW-18629274335/NjD8CPv1n8odEN_VkLNF';

/**
 * Dispara o evento de conversão de login do Google Ads (AW-18629274335/NjD8CPv1n8odEN_VkLNF)
 * e notifica o dataLayer apenas quando o usuário conclui explicitamente o login Google.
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
      window.gtag('event', 'conversion', {
        send_to: GOOGLE_ADS_LOGIN_SEND_TO,
        value: 1.0,
        currency: 'BRL',
        transaction_id: '',
      });
    } else if (typeof window.gtag_report_conversion === 'function') {
      window.gtag_report_conversion();
    }
  } catch (_) {}
}
