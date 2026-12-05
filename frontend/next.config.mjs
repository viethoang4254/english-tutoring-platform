const localName = /(?:^|\.)(?:localhost[46]?(?:\.localdomain[46]?)?|ip6-(?:localhost|loopback))$/;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const localIpv4 = /^(?:127(?:\.\d+){3}|0\.0\.0\.0)$/;

// URL canonicalizes numeric hosts, including abbreviated IPv4 and IPv6 literals.
const localIpv6 = /^\[::(?:1|(?:(?:ffff:)(?:0:)?)?(?:7f[0-9a-f]{2}:[0-9a-f]{1,4}|0:0))?\]$/;

function invalidDeploymentHost(hostname) {
  const host = hostname.replace(/\.$/, "");
  if (host.startsWith("[")) return localIpv6.test(host);
  return localName.test(host) || localIpv4.test(host) ||
    host.length > 253 || host.split(".").some(label => !dnsLabel.test(label));
}

export default function nextConfig() {
  if (process.env.APP_DEPLOYMENT === "production") {
    const value = process.env.NEXT_PUBLIC_API_ORIGIN;
    let api;
    try {
      api = new URL(value ?? "");
    } catch {
      throw new Error("A deployment requires a non-loopback HTTPS NEXT_PUBLIC_API_ORIGIN.");
    }
    if (api.protocol !== "https:" || api.port === "0" || invalidDeploymentHost(api.hostname) || value !== api.origin) {
      throw new Error("A deployment requires a non-loopback HTTPS NEXT_PUBLIC_API_ORIGIN.");
    }
  }
  return {};
}
