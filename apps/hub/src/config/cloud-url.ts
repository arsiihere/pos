// 09 §6.13 H-1 (00 v1.20 §3.10): the branch API key crosses the wire to cloud_base_url. A URL that is not
// https, outside loopback, or not a URL at all, is insecure: the hub warns at boot (and never refuses to boot).
export function isInsecureCloudUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  if (parsed.protocol === 'https:') return false;
  const host = parsed.hostname;
  if (host === 'localhost' || host === '[::1]') return false;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return false;
  return true;
}
