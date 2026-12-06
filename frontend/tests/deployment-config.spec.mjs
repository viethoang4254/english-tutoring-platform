import assert from "node:assert/strict";
import { test } from "node:test";
import nextConfig from "../next.config.mjs";

function configure(t, deployment, origin, rewriteTarget) {
  for (const [key, value] of Object.entries({
    APP_DEPLOYMENT: deployment, NEXT_PUBLIC_API_ORIGIN: origin, API_REWRITE_TARGET_ORIGIN: rewriteTarget,
  })) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

test("deployment rejects loopback, unspecified, insecure or invalid API origins", (t) => {
  configure(t, "production", "");
  for (const origin of [
    undefined, "", "api.example.org", "http://api.example.org", "ftp://api.example.org",
    "https://localhost:8081", "https://localhost.", "https://service.localhost.",
    "https://localHOST", "https://localhost.localdomain", "https://ip6-loopback",
    "https://127.0.0.1", "https://127.255.255.255", "https://127.1:8081",
    "https://2130706433", "https://0x7f000001", "https://0177.0.0.1",
    "https://0.0.0.0", "https://[::]", "https://[::1]:8081",
    "https://[0:0:0:0:0:0:0:1]", "https://[::ffff:127.0.0.1]",
    "https://[::ffff:7fff:ffff]", "https://[::7f00:1]", "https://[::ffff:0:7f00:1]",
    "https://[::ffff:0:0]", "https://api.example.org/api/v1", "https://api.example.org/",
    "https://someone:secret@api.example.org", "https://api.example.org?x=1",
    "https://api.example.org#fragment", "https://api..example.org", "https://-api.example.org",
    "https://api_example.org", "https://api.example.org:0", "https://api.example.org:99999",
  ]) {
    if (origin === undefined) delete process.env.NEXT_PUBLIC_API_ORIGIN;
    else process.env.NEXT_PUBLIC_API_ORIGIN = origin;
    assert.throws(nextConfig, /requires a non-loopback HTTPS/, String(origin));
  }
});

test("deployment accepts canonical HTTPS DNS, IPv4 and IPv6 origins", (t) => {
  configure(t, "production", "");
  for (const origin of ["https://api.example.org", "https://api.example.org.:8443",
    "https://127.example.org", "https://192.0.2.10", "https://[2001:db8::10]"]) {
    process.env.NEXT_PUBLIC_API_ORIGIN = origin;
    assert.deepEqual(nextConfig(), {});
  }
});

test("local development and the Windows TEST build keep their loopback origin", (t) => {
  configure(t, "", "http://localhost:8081");
  assert.deepEqual(nextConfig(), {});
});

test("production proxies only the API prefix to the fixed HTTPS backend and disables CDN rewrite caching", async (t) => {
  configure(t, "production", "https://learn.example.org", "https://backend.onrender.com");
  const config = nextConfig();
  assert.deepEqual(await config.rewrites(), [{
    source: "/api/v1/:path*",
    destination: "https://backend.onrender.com/api/v1/:path*",
  }]);
  assert.deepEqual(await config.headers(), [{
    source: "/api/v1/:path*",
    headers: [{ key: "x-vercel-enable-rewrite-caching", value: "0" }],
  }]);
});

test("production rejects a rewrite target with invalid origin or a self-rewrite", (t) => {
  configure(t, "production", "https://learn.example.org", "https://learn.example.org");
  assert.throws(nextConfig, /must differ/);
  for (const target of ["http://api.example.org", "https://127.1", "https://api.example.org/api/v1",
    "https://api.example.org?path=1", "https://user:secret@api.example.org"]) {
    process.env.API_REWRITE_TARGET_ORIGIN = target;
    assert.throws(nextConfig, /requires a non-loopback HTTPS API_REWRITE_TARGET_ORIGIN/);
  }
});

test("a local rewrite can point to a loopback backend", async (t) => {
  configure(t, "", "http://127.0.0.1:3000", "http://127.0.0.1:8081");
  assert.equal((await nextConfig().rewrites())[0].destination, "http://127.0.0.1:8081/api/v1/:path*");
});
