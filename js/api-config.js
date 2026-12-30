/**
 * PBAT-KOH TEMA — Centralized API Configuration & Resilient Fetch Client
 * Single source of truth for all frontend portals (Admin, Captain, Coordinator,
 * Institutional Head, and Public Registration).
 */
(function (global) {
    'use strict';

    const PRODUCTION_API_BASE = 'https://batkoh-backend.onrender.com/api';
    const LOCAL_API_BASE = 'http://localhost:3000/api';
    const SAME_ORIGIN_PROXY_BASE = '/api';
    const TRANSPORT_STORAGE_KEY = 'batkoh_api_transport';

    const hostname = (global.location && global.location.hostname) || '';
    const protocol = (global.location && global.location.protocol) || '';

    // Strictly use localhost ONLY during local HTTP development.
    // All production / hosted origins ALWAYS route to the Render backend.
    const isLocalDev =
        protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');

    const isHostedOrigin =
        !isLocalDev && (protocol === 'https:' || protocol === 'http:') && Boolean(hostname);

    const primaryApiBase = isLocalDev ? LOCAL_API_BASE : PRODUCTION_API_BASE;

    function getPreferredTransport() {
        if (!isHostedOrigin) return 'direct';
        try {
            return global.sessionStorage.getItem(TRANSPORT_STORAGE_KEY) === 'proxy'
                ? 'proxy'
                : 'direct';
        } catch (e) {
            return 'direct';
        }
    }

    function setPreferredTransport(mode) {
        if (!isHostedOrigin) return;
        try {
            if (mode === 'proxy') {
                global.sessionStorage.setItem(TRANSPORT_STORAGE_KEY, 'proxy');
            } else {
                global.sessionStorage.removeItem(TRANSPORT_STORAGE_KEY);
            }
        } catch (e) {
            // Ignore storage errors in restricted/private browser contexts
        }
    }

    function stripTrailingSlash(path) {
        if (!path || path === '/') return '/';
        const qIndex = path.indexOf('?');
        const pathname = qIndex >= 0 ? path.slice(0, qIndex) : path;
        const query = qIndex >= 0 ? path.slice(qIndex) : '';
        const cleanPath = pathname.length > 1 && pathname.endsWith('/')
            ? pathname.slice(0, -1)
            : pathname;
        return cleanPath + query;
    }

    function normalizeEndpoint(pathOrUrl) {
        const raw = String(pathOrUrl || '').trim();
        if (!raw) return '/';
        if (raw.startsWith(PRODUCTION_API_BASE)) {
            return stripTrailingSlash(raw.slice(PRODUCTION_API_BASE.length) || '/');
        }
        if (raw.startsWith(LOCAL_API_BASE)) {
            return stripTrailingSlash(raw.slice(LOCAL_API_BASE.length) || '/');
        }
        if (raw === SAME_ORIGIN_PROXY_BASE || raw.startsWith(SAME_ORIGIN_PROXY_BASE + '/')) {
            return stripTrailingSlash(raw.slice(SAME_ORIGIN_PROXY_BASE.length) || '/');
        }
        if (/^https?:\/\//i.test(raw)) {
            return raw;
        }
        const prefixed = raw.startsWith('/') ? raw : '/' + raw;
        return stripTrailingSlash(prefixed);
    }

    function getEffectiveApiBase() {
        if (isLocalDev) return LOCAL_API_BASE;
        return getPreferredTransport() === 'proxy'
            ? SAME_ORIGIN_PROXY_BASE
            : PRODUCTION_API_BASE;
    }

    function buildUrl(pathOrUrl, forceMode) {
        const endpoint = normalizeEndpoint(pathOrUrl);
        if (/^https?:\/\//i.test(endpoint)) {
            return endpoint;
        }
        if (isLocalDev) {
            return LOCAL_API_BASE + endpoint;
        }
        const mode = forceMode || getPreferredTransport();
        const base = mode === 'proxy' ? SAME_ORIGIN_PROXY_BASE : PRODUCTION_API_BASE;
        return base + endpoint;
    }

    async function fetchWithTimeout(url, options, timeoutMs) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller
            ? global.setTimeout(function () { controller.abort(); }, timeoutMs)
            : null;
        try {
            const fetchOpts = Object.assign({}, options);
            if (controller && !fetchOpts.signal) {
                fetchOpts.signal = controller.signal;
            }
            return await global.fetch(url, fetchOpts);
        } finally {
            if (timer !== null) global.clearTimeout(timer);
        }
    }

    function isGatewayError(status) {
        return status === 502 || status === 503 || status === 504;
    }

    /**
     * Resilient API fetch:
     * 1. On production, targets https://batkoh-backend.onrender.com/api by default.
     * 2. If a direct Render request fails at the network layer (DNS/ISP block/TLS/timeout,
     *    such as on Airtel mobile networks) or hits a gateway error, automatically retries
     *    via same-origin /api/* (rewritten by Vercel Edge to Render) and caches the working
     *    transport for the browser session.
     */
    async function apiFetch(pathOrUrl, options) {
        const opts = options ? Object.assign({}, options) : {};
        const customTimeout = opts.timeoutMs;
        delete opts.timeoutMs;

        const endpoint = normalizeEndpoint(pathOrUrl);
        if (isLocalDev || /^https?:\/\//i.test(endpoint)) {
            return fetchWithTimeout(buildUrl(endpoint), opts, customTimeout || 30000);
        }

        const primaryMode = getPreferredTransport();
        const fallbackMode = primaryMode === 'proxy' ? 'direct' : 'proxy';
        const primaryUrl = buildUrl(endpoint, primaryMode);
        const primaryTimeout = customTimeout || (primaryMode === 'direct' ? 20000 : 45000);
        const fallbackTimeout = customTimeout || 45000;

        try {
            const res = await fetchWithTimeout(primaryUrl, opts, primaryTimeout);
            if (isGatewayError(res.status) && isHostedOrigin) {
                await new Promise(function (r) { global.setTimeout(r, 1200); });
                const retryRes = await fetchWithTimeout(
                    buildUrl(endpoint, fallbackMode),
                    opts,
                    fallbackTimeout
                );
                if (!isGatewayError(retryRes.status) && retryRes.status !== 404) {
                    setPreferredTransport(fallbackMode);
                    return retryRes;
                }
            }
            return res;
        } catch (err) {
            if (!isHostedOrigin) {
                throw err;
            }
            const fallbackUrl = buildUrl(endpoint, fallbackMode);
            const fallbackRes = await fetchWithTimeout(fallbackUrl, opts, fallbackTimeout);
            if (fallbackRes.status !== 404) {
                setPreferredTransport(fallbackMode);
            }
            return fallbackRes;
        }
    }

    /**
     * Safely parses JSON response bodies without throwing SyntaxError on HTML/text error responses.
     */
    async function parseJsonSafe(response) {
        try {
            const text = await response.text();
            if (!text) return {};
            return JSON.parse(text);
        } catch (e) {
            return {};
        }
    }

    /**
     * Non-blocking warm-up ping to wake Render cold starts and pre-detect reachable transport
     * while the user is filling a form or logging in.
     */
    let warmupPromise = null;
    function warmup() {
        if (!isHostedOrigin || warmupPromise) return warmupPromise;
        warmupPromise = apiFetch('/health', {
            method: 'GET',
            cache: 'no-store',
            timeoutMs: 45000,
        }).catch(function () {
            return null;
        });
        return warmupPromise;
    }

    function getNetworkErrorMessage(customMessage) {
        if (isLocalDev) {
            return customMessage || 'Network error: Unable to reach the local API server (http://localhost:3000).';
        }
        return customMessage || 'Network error: Unable to reach the server. Please check your internet connection and try again.';
    }

    global.BATKOH_API = {
        PRODUCTION_API_BASE: PRODUCTION_API_BASE,
        LOCAL_API_BASE: LOCAL_API_BASE,
        isLocalDev: isLocalDev,
        primaryApiBase: primaryApiBase,
        getBaseUrl: getEffectiveApiBase,
        buildUrl: buildUrl,
        fetch: apiFetch,
        parseJsonSafe: parseJsonSafe,
        warmup: warmup,
        getNetworkErrorMessage: getNetworkErrorMessage,
    };

    // Global API_BASE exposed for backward compatibility
    global.API_BASE = primaryApiBase;
})(window);
