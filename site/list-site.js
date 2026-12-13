// list-site.js: the "List this site for a signed stamp" link under a report, and the address
// rule it shares with the listing robot (tools/list-site.mjs).
//
// The link opens a listing request on GitHub (the form in .github/ISSUE_TEMPLATE/list-site.yml)
// with the address filled in. The robot checks the address again, inspects the network and opens
// the pull request that adds it to tools/receipt-sites.json. Only the public address is sent.

export const NEW_REQUEST = "https://github.com/montbaga/agent-customs/issues/new";
export const LISTABLE_VERDICTS = new Set(["CLEARED", "CONDITIONS"]);

const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const RESERVED_TLD = /\.(?:localhost|local|test|invalid|example|internal|lan|home|arpa)$/;
const PATH = /^(?:\/[A-Za-z0-9._~-]+)+$/;
// The desk's own samples are demonstrations, some deliberately unsafe in ways only the AI
// double-check catches, so they never get a stamp.
export const DEMO_SAMPLES = "https://montbaga.github.io/agent-customs/samples/";

/**
 * True for a host name on the public internet: letters, digits and hyphens with a real
 * top-level domain. IP addresses, single names such as "intranet" and reserved names such as
 * "foo.localhost" or "router.lan" are not.
 *
 * :param hostname: A URL's hostname.
 */
export function isPublicHostname(hostname) {
  const host = String(hostname || "").toLowerCase();
  return HOSTNAME.test(host) && !RESERVED_TLD.test(host);
}

/**
 * The address to list, or "" when it is not a plain public https address.
 *
 * Accepted: https on the default port, a host name with a real top-level domain (no IP address),
 * no user name, and a path of letters, digits and . _ ~ - between slashes. The query and the
 * fragment are dropped, and so is a trailing slash. The desk's own samples are refused.
 *
 * :param input: The address as typed or inspected.
 * :return: The address in the form the list stores, or "".
 */
export function listableAddress(input) {
  let url;
  try { url = new URL(String(input ?? "").trim()); } catch { return ""; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.port || url.username || url.password) return "";
  if (!isPublicHostname(host)) return "";
  const pathname = url.pathname.replace(/\/+$/, "");
  if (pathname.length > 400 || !PATH.test(pathname) || /\/\.{1,2}(?:\/|$)/.test(pathname)) return "";
  const address = `https://${host}${pathname}`;
  return address.startsWith(DEMO_SAMPLES) ? "" : address;
}

/**
 * The address of a prefilled listing request for one report.
 *
 * :param report: A report from inspectNetworkUrl.
 * :return: The GitHub address, or "" when the network is not cleared or its address is not listable.
 */
export function listSiteUrl(report) {
  if (!LISTABLE_VERDICTS.has(report?.verdict?.code)) return "";
  const network = listableAddress(report?.target?.url);
  if (!network) return "";
  const params = new URLSearchParams({ template: "list-site.yml", title: `List: ${new URL(network).host}`, network });
  return `${NEW_REQUEST}?${params}`;
}
