const axios = require('axios');
const config = require('../../config');

// Multiple User-Agents to rotate
const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
];

/**
 * Get a random User-Agent
 */
function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

/**
 * Get browser-like headers
 */
function getHeaders() {
  const userAgent = getRandomUserAgent();
  return {
    'User-Agent': userAgent,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'Connection': 'keep-alive',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Ch-Ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': '"Windows"',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'Cache-Control': 'max-age=0',
    'Referer': 'https://www.amazon.com/',
    'DNT': '1'
  };
}

// Create axios instance
const httpClient = axios.create({
  timeout: 30000,
  maxRedirects: 5,
  validateStatus: (status) => status < 500
});

/**
 * Make a GET request with retry logic
 * @param {string} url - URL to fetch
 * @param {number} retries - Number of retries (default from config)
 * @returns {Promise<{success: boolean, data: string|null, status: number, error: string|null}>}
 */
async function fetchPage(url, retries = config.maxRetries) {
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      // Add delay before each request to appear more human-like
      if (attempt > 0) {
        const jitter = Math.random() * 2000;
        await sleep(3000 + jitter);
      }

      const headers = getHeaders();
      console.log(`[HTTP] Fetching: ${url} (attempt ${attempt + 1})`);

      const response = await httpClient.get(url, { headers });

      // Check for rate limiting
      if (response.status === 429) {
        console.warn(`[HTTP] Rate limited (429) on attempt ${attempt + 1}`);
        lastError = 'Rate limited (429)';

        if (attempt < retries) {
          const backoffDelay = Math.pow(2, attempt) * 5000; // Exponential backoff
          console.log(`[HTTP] Backing off for ${backoffDelay}ms`);
          await sleep(backoffDelay);
          continue;
        }

        return {
          success: false,
          data: null,
          status: 429,
          error: 'Rate limited after retries'
        };
      }

      // Check for service unavailable
      if (response.status === 503) {
        console.warn(`[HTTP] Service unavailable (503) on attempt ${attempt + 1}`);
        lastError = 'Service unavailable (503)';

        if (attempt < retries) {
          const backoffDelay = Math.pow(2, attempt) * 3000;
          await sleep(backoffDelay);
          continue;
        }

        return {
          success: false,
          data: null,
          status: 503,
          error: 'Service unavailable after retries'
        };
      }

      // Check for CAPTCHA
      if (response.data && isCaptchaPage(response.data)) {
        console.warn(`[HTTP] CAPTCHA detected on attempt ${attempt + 1}`);
        return {
          success: false,
          data: null,
          status: response.status,
          error: 'CAPTCHA_DETECTED'
        };
      }

      // Success
      if (response.status === 200) {
        return {
          success: true,
          data: response.data,
          status: 200,
          error: null
        };
      }

      // Other status codes
      return {
        success: false,
        data: response.data,
        status: response.status,
        error: `HTTP ${response.status}`
      };

    } catch (error) {
      lastError = error.message;
      console.error(`[HTTP] Error on attempt ${attempt + 1}: ${error.message}`);

      if (attempt < retries) {
        const backoffDelay = Math.pow(2, attempt) * 2000;
        await sleep(backoffDelay);
      }
    }
  }

  return {
    success: false,
    data: null,
    status: 0,
    error: lastError || 'Unknown error'
  };
}

/**
 * Check if the response is a CAPTCHA page
 * @param {string} html - HTML content
 * @returns {boolean}
 */
function isCaptchaPage(html) {
  if (typeof html !== 'string') return false;

  const captchaIndicators = [
    'Type the characters you see in this image',
    'Enter the characters you see below',
    'Sorry, we just need to make sure you\'re not a robot',
    'api-services-support@amazon.com',
    'To discuss automated access to Amazon data'
  ];

  return captchaIndicators.some(indicator => html.includes(indicator));
}

/**
 * Check if the response indicates the page was not found
 * @param {string} html - HTML content
 * @returns {boolean}
 */
function isNotFoundPage(html) {
  if (typeof html !== 'string') return false;

  const notFoundIndicators = [
    'Page Not Found',
    'We\'re sorry. The Web address you entered is not a functioning page',
    'ASIN not found',
    'The page you requested cannot be found'
  ];

  return notFoundIndicators.some(indicator => html.includes(indicator));
}

/**
 * Sleep for specified milliseconds
 * @param {number} ms - Milliseconds to sleep
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = {
  fetchPage,
  isCaptchaPage,
  isNotFoundPage,
  httpClient
};
