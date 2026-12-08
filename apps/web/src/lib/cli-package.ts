/**
 * Every claim here is taken from the CLI's own command surface (`sketchi
 * --help`) and its published npm metadata. Do not add a capability that the
 * binary does not have, and do not hard-code a version: npm already shows the
 * current one, and a number in copy goes stale the next time we publish.
 */

import { SITE_URL } from "./site-meta";

/** Public package name. Never the workspace name `@sketchi/cli`. */
const CLI_PACKAGE_NAME = "sketchi";

export const REPO_URL = "https://github.com/shpitdev/sketchi";

export const CLI_NPM_URL = `https://www.npmjs.com/package/${CLI_PACKAGE_NAME}`;

export const CLI_INSTALL_SCRIPT_SOURCE_URL =
	"https://raw.githubusercontent.com/shpitdev/sketchi/main/install.sh";

const CLI_INSTALL_SCRIPT_URL = `${SITE_URL}/install.sh`;

export const CLI_INSTALL_COMMAND = `curl -fsSL ${CLI_INSTALL_SCRIPT_URL} | sh`;

export const CLI_NPM_INSTALL_COMMAND = `npm install -g ${CLI_PACKAGE_NAME}`;

/** From the published package's `engines.node`. */
export const CLI_NODE_REQUIREMENT = "Node.js 24.13.0 or newer";

export const CLI_EXAMPLE_COMMAND = `sketchi generate \\
  --prompt "Deploy with GitHub Actions, Docker and Cloudflare Workers"`;
