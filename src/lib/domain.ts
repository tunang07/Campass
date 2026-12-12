/**
 * Canonical Cloudflare & Custom Domain Topology for CamPass v4.1.
 * Owner controls `doantunanghy.dpdns.org` via Cloudflare DNS, WAF, and Email Routing.
 */
export const CAMPASS_VERSION = '4.1.0' as const;
export const CAMPASS_RELEASE = `campass@${CAMPASS_VERSION}` as const;

export const DOMAIN_TOPOLOGY = {
  rootDomain: 'doantunanghy.dpdns.org',
  wildcardOrigin: 'https://*.doantunanghy.dpdns.org',
  productionHost: 'campass.doantunanghy.dpdns.org',
  productionUrl: 'https://campass.doantunanghy.dpdns.org',
  stagingHost: 'staging.campass.doantunanghy.dpdns.org',
  stagingUrl: 'https://staging.campass.doantunanghy.dpdns.org',
  transactionalSenderEmail: 'noreply@doantunanghy.dpdns.org',
  transactionalSenderName: 'CamPass Cong Dong Sinh Vien Ha Noi',
  supportEmail: 'support@doantunanghy.dpdns.org',
  timezone: 'Asia/Ho_Chi_Minh',
} as const;

export function isTrustedCamPassOrigin(originUrl: string): boolean {
  try {
    const parsed = new URL(originUrl);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === DOMAIN_TOPOLOGY.productionHost ||
        parsed.hostname === DOMAIN_TOPOLOGY.stagingHost ||
        parsed.hostname.endsWith(`.${DOMAIN_TOPOLOGY.rootDomain}`))
    );
  } catch {
    return false;
  }
}
