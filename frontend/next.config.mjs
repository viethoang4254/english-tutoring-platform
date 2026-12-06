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

function deploymentOrigin(name, allowLocalHttp = false) {
  const value = process.env[name];
  const invalid = () => new Error(`A deployment requires a non-loopback HTTPS ${name}.`);
  let url;
  try {
    url = new URL(value ?? "");
  } catch {
    throw invalid();
  }
  const publicHttps = url.protocol === "https:" && !invalidDeploymentHost(url.hostname);
  const localHttp = allowLocalHttp && url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!publicHttps && !localHttp) || url.port === "0" || value !== url.origin) throw invalid();
  return url.origin;
}

export default function nextConfig() {
  const production = process.env.APP_DEPLOYMENT === "production";
  if (!process.env.API_REWRITE_TARGET_ORIGIN) {
    if (production) deploymentOrigin("NEXT_PUBLIC_API_ORIGIN");
    return {};
  }
  const browserOrigin = deploymentOrigin("NEXT_PUBLIC_API_ORIGIN", !production);
  const target = deploymentOrigin("API_REWRITE_TARGET_ORIGIN", !production);
  if (browserOrigin === target) throw new Error("The API rewrite target must differ from the browser origin.");
  const source = "/api/v1/:path*";
  return {
    async rewrites() {
      return [{ source, destination: `${target}/api/v1/:path*` }];
    },
    async headers() {
      return [{ source, headers: [{ key: "x-vercel-enable-rewrite-caching", value: "0" }] }];
    },
  };
}
