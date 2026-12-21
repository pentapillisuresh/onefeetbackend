import { assert } from '../utils/errors.js';

// ========================================
// OTP GATEWAY CONFIGURATION
// ========================================

export function otpConfig() {
  const {
    NODE_ENV,
    HOST,

    OTP_API_URL,
    OTP_API_USER,
    OTP_API_PASS,
    OTP_API_SENDER,

    OTP_SUCCESS_PATTERN,
    OTP_TEXT_TEMPLATE,

    OTP_ALLOW_INSECURE_HTTP,
    OTP_TEST_PHONE,
  } = process.env;

  // Validate gateway URL
  assert(
    OTP_API_URL,
    503,
    'OTP_API_URL is missing'
  );

  let url;

  try {
    url = new URL(OTP_API_URL);
  } catch {
    assert(
      false,
      503,
      'Invalid OTP API URL'
    );
  }

  // Allow HTTP only for explicitly
  // enabled local development testing
  const allowInsecureHttp =
    NODE_ENV === 'development' &&
    OTP_ALLOW_INSECURE_HTTP === 'true' &&
    ['127.0.0.1', 'localhost'].includes(
      HOST || '127.0.0.1'
    );

  // Validate connection protocol
  assert(
    url.protocol === 'https:' ||
      (
        url.protocol === 'http:' &&
        allowInsecureHttp
      ),
    503,
    'OTP gateway requires HTTPS'
  );

  // Restrict HTTP requests to test number
  if (url.protocol === 'http:') {
    assert(
      /^[6-9]\d{9}$/.test(
        OTP_TEST_PHONE || ''
      ),
      503,
      'OTP_TEST_PHONE is required for HTTP testing'
    );
  }

  // Validate gateway username
  assert(
    OTP_API_USER,
    503,
    'OTP_API_USER is missing'
  );

  // Validate gateway password
  assert(
    OTP_API_PASS,
    503,
    'OTP_API_PASS is missing'
  );

  // Validate gateway sender ID
  assert(
    OTP_API_SENDER,
    503,
    'OTP_API_SENDER is missing'
  );

  // Validate SMS message template
  assert(
    OTP_TEXT_TEMPLATE?.includes('{otp}'),
    503,
    'OTP_TEXT_TEMPLATE must contain {otp}'
  );

  // Validate success response pattern
  assert(
    OTP_SUCCESS_PATTERN,
    503,
    'OTP_SUCCESS_PATTERN is missing'
  );

  let pattern;

  try {
    pattern = new RegExp(
      OTP_SUCCESS_PATTERN,
      'i'
    );
  } catch {
    assert(
      false,
      503,
      'Invalid OTP_SUCCESS_PATTERN'
    );
  }

  return {
    url,

    user: OTP_API_USER,
    pass: OTP_API_PASS,
    sender: OTP_API_SENDER,

    pattern,

    template: OTP_TEXT_TEMPLATE,

    testPhone: OTP_TEST_PHONE,
  };
}

// ========================================
// SEND MOBILE OTP
// ========================================

export async function sendOtp(phone, code) {
  const {
    url,
    user,
    pass,
    sender,
    pattern,
    template,
    testPhone,
  } = otpConfig();

  // Normalize mobile number
  const mobile = String(phone)
    .trim()
    .replace(/^\+91/, '');

  // Validate Indian mobile number
  assert(
    /^[6-9]\d{9}$/.test(mobile),
    400,
    'Invalid mobile number'
  );

  // Validate four-digit OTP
  assert(
    /^\d{4}$/.test(String(code)),
    500,
    'Invalid OTP format'
  );

  // Restrict insecure HTTP testing
  // to the configured mobile number
  if (url.protocol === 'http:') {
    assert(
      mobile === testPhone,
      403,
      'HTTP OTP testing is restricted to the test mobile number'
    );
  }

  // Insert generated OTP into the
  // approved SMS template
  const message = template.replaceAll(
    '{otp}',
    String(code)
  );

  // Prepare Twinto gateway query parameters
  url.search = new URLSearchParams({
    user,
    pass,
    sender,

    phone: mobile,

    text: message,

    priority: 'ndnd',

    stype: 'normal',
  }).toString();

  let response;
  let responseBody;

  // ======================================
  // CALL SMS GATEWAY
  // ======================================

  try {
    response = await fetch(url, {
      method: 'GET',

      signal: AbortSignal.timeout(12000),

      redirect: 'error',

      cache: 'no-store',
    });

    responseBody = await response.text();
  } catch (error) {
    console.error(
      'OTP Gateway Connection Error:',
      {
        name: error.name,

        code:
          error.cause?.code || 'UNKNOWN',
      }
    );

    assert(
      false,
      502,
      'Unable to connect to the OTP gateway'
    );
  }

  // ======================================
  // VALIDATE PROVIDER RESPONSE
  // ======================================

  // Trim unnecessary surrounding whitespace
  const normalizedResponse =
    responseBody.trim();

  // Match the provider's success pattern
  const success = pattern.test(
    normalizedResponse
  );

  // Safe development debugging logs
  // Do not print credentials, OTP or full URL
  if (process.env.NODE_ENV === 'development') {
    console.log(
      'SMS Gateway HTTP Status:',
      response.status
    );

    console.log(
      'SMS Gateway Success Match:',
      success
    );
  }

  // Accept only validated provider success
  assert(
    response.ok && success,
    502,
    'OTP gateway rejected request'
  );
}