// Asserts the load-balancing and resilience settings of client/Caddyfile.
//
// Reads the JSON that `caddy adapt` produces on stdin, so the check runs on
// what Caddy will actually do rather than on the text of the file:
//
//   caddy adapt --config client/Caddyfile --adapter caddyfile \
//     | node client/scripts/check-caddyfile.mjs
//
// `caddy validate` only proves the file parses. This also fails if someone
// drops the retry, timeout or passive health settings that keep the API up
// while one replica restarts.
import { readFileSync } from "node:fs";

const SECOND = 1e9; // Caddy encodes durations as nanoseconds
const failures = [];

const expect = (label, actual, expected) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};

const findHandlers = (node, name, found = []) => {
  if (Array.isArray(node)) {
    node.forEach((item) => findHandlers(item, name, found));
  } else if (node && typeof node === "object") {
    if (node.handler === name) found.push(node);
    Object.values(node).forEach((value) => findHandlers(value, name, found));
  }
  return found;
};

const config = JSON.parse(readFileSync(0, "utf8"));
const proxies = findHandlers(config, "reverse_proxy");
expect("reverse_proxy handlers", proxies.length, 1);

const [proxy = {}] = proxies;
const dynamic = proxy.dynamic_upstreams ?? {};
const balancing = proxy.load_balancing ?? {};
const passive = proxy.health_checks?.passive ?? {};
const active = proxy.health_checks?.active ?? {};

// Resolve every backend replica through DNS, not one fixed address.
expect("dynamic upstream source", dynamic.source, "a");
expect("dynamic upstream name", dynamic.name, "backend");
expect("dynamic upstream port", dynamic.port, "8000");
expect("dynamic upstream refresh", dynamic.refresh, 5 * SECOND);
expect("dynamic upstream dial_timeout", dynamic.dial_timeout, 2 * SECOND);

// Spread load and retry only requests that are safe to repeat.
expect("lb policy", balancing.selection_policy?.policy, "least_conn");
expect("lb try_duration", balancing.try_duration, 5 * SECOND);
expect("lb retry_match", balancing.retry_match, [{ method: ["GET", "HEAD"] }]);

// Passive checks pull a failing replica out of rotation between active probes.
expect("passive fail_duration", passive.fail_duration, 30 * SECOND);
expect("passive max_fails", passive.max_fails, 2);
expect("passive unhealthy_status", passive.unhealthy_status, [502, 504]);
expect("passive unhealthy_latency (must stay unset)", passive.unhealthy_latency, undefined);

// Active probe keeps working.
expect("active health uri", active.uri, "/api/health");
expect("active health interval", active.interval, 10 * SECOND);
expect("active health timeout", active.timeout, 5 * SECOND);

// Resume uploads stay capped at the edge.
const bodyLimits = findHandlers(config, "request_body");
expect("request_body handlers", bodyLimits.length, 1);
expect("request_body max_size", bodyLimits[0]?.max_size, 6_000_000);

if (failures.length > 0) {
  console.error(`Caddyfile check failed (${failures.length}):`);
  failures.forEach((failure) => console.error(`  - ${failure}`));
  process.exit(1);
}
console.log("Caddyfile check passed");
