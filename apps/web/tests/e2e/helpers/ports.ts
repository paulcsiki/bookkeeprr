/**
 * Host port of the Caddy forward-auth proxy in docker-compose.e2e.yml.
 * Override with BOOKKEEPRR_E2E_CADDY_PORT when 18081 is taken on the host;
 * compose reads the same variable for its port mapping.
 */
export const CADDY_PORT = process.env.BOOKKEEPRR_E2E_CADDY_PORT ?? '18081';
export const CADDY_URL = `http://localhost:${CADDY_PORT}`;

/**
 * Host port of the mock OAuth2 server. Override with BOOKKEEPRR_E2E_OAUTH_PORT
 * when 18080 is taken on the host; docker-compose.e2e.yml reads the same var.
 */
export const OAUTH_PORT = process.env.BOOKKEEPRR_E2E_OAUTH_PORT ?? '18080';
