// Custom error class to extend the built-in Error class with additional properties
class ExtendableError extends Error {
  constructor(message, status, isPublic) {
    // Calling the parent class (Error) constructor with the error message
      super(message)
    // Setting the name of the error to the class name (ExtendableError)
      this.name = this.constructor.name
    // Assigning the error message
      this.message = message
    // Assigning the HTTP status code for the error (e.g., 400, 500)
      this.status = status
    // Flag to indicate whether the error message should be publicly visible
      this.isPublic = isPublic
    // Flag to indicate if the error is operational (i.e., expected errors)
      this.isOperational = true // This is required since bluebird 4 doesn't append it anymore.
      if (typeof Error.captureStackTrace === 'function') {
          Error.captureStackTrace(this, this.constructor);
      } else {
          this.stack = (new Error(message)).stack;
      }
  }
}

// APIError class that extends ExtendableError, specifically for API-related errors
class APIError extends ExtendableError {
  constructor(message, status = 500, code = 'INTERNAL_ERROR', isPublic = process.env.NODE_ENV !== 'production') {
    // Calling the parent class (ExtendableError) constructor
    // Sets the default status to 500 (Internal Server Error) if not provided
    // isPublic defaults to false in production, true in other environments (e.g., development)
      super(message, status, isPublic)
      this.code = code // Machine-readable error code for frontend
  }
}

/**
 * Standard error codes for API responses
 * Use these constants for consistency across the application
 */
export const ERROR_CODES = {
  // Authentication (401)
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  TOKEN_INVALID: 'TOKEN_INVALID',

  // Authorization (403)
  FORBIDDEN: 'FORBIDDEN',
  CSRF_INVALID: 'CSRF_INVALID',
  CSRF_PROTECTION_ERROR: 'CSRF_PROTECTION_ERROR',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  COMPANY_SUSPENDED: 'COMPANY_SUSPENDED', // PLAN-008: the user's company isn't Active

  // Locked (423) — unused since CR-056 (sign-in slows down instead: LOGIN_SLOW_DOWN)
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',

  // CR-056: account security
  LOGIN_SLOW_DOWN: 'LOGIN_SLOW_DOWN', // 429: too many wrong passwords lately — wait Retry-After
  TOTP_INVALID: 'TOTP_INVALID', // 401: a wrong or used authenticator / recovery code

  // Not Found (404)
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',

  // Validation (400)
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  INVALID_INPUT: 'INVALID_INPUT',
  INVALID_STATUS: 'INVALID_STATUS',

  // Conflict (409)
  DUPLICATE_ENTRY: 'DUPLICATE_ENTRY',
  USERNAME_TAKEN: 'USERNAME_TAKEN',

  // Rate Limiting (429)
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',

  // Unavailable (503)
  CAMERA_OFFLINE: 'CAMERA_OFFLINE',
  // PLAN-003: a closure would land on live bookings — error.conflicts lists them
  BOOKINGS_IN_THE_WAY: 'BOOKINGS_IN_THE_WAY',
  // PLAN-002 Phase I (unused since PLAN-008 phase F: enroll keys are per company, and a
  // missing one is refused like a wrong key)
  ENROLLMENT_DISABLED: 'ENROLLMENT_DISABLED',
  // CR-040: Google Drive didn't answer the API for a box's upload — the box tries again
  DRIVE_UNAVAILABLE: 'DRIVE_UNAVAILABLE',
  // CR-040: an old recorder box tried the removed upload to the API
  BOX_UPDATE_REQUIRED: 'BOX_UPDATE_REQUIRED',
  // PLAN-006: booking online needs a player signed in with Google
  PLAYER_SIGN_IN_REQUIRED: 'PLAYER_SIGN_IN_REQUIRED',
  // PLAN-006: Google sign-in for players isn't set up on this server
  PLAYER_SIGN_IN_OFF: 'PLAYER_SIGN_IN_OFF',
  // PLAN-006: a player must complete their profile (name, phone) before booking
  PROFILE_INCOMPLETE: 'PROFILE_INCOMPLETE',
  // BUG-042: the player still has an unpaid online booking (order) — pay it first
  UNPAID_BOOKING: 'UNPAID_BOOKING',
  FIND_GAME_RETIRED: 'FIND_GAME_RETIRED',
  // PLAN-012: a TLPE company's checkout needs a payment method the player picked
  PAYMENT_METHOD: 'PAYMENT_METHOD',
  // PLAN-012: the payment provider refused the credentials being saved, or couldn't be reached
  PAYMENT_CREDENTIALS_REFUSED: 'PAYMENT_CREDENTIALS_REFUSED',
  PAYMENT_PROVIDER_UNREACHABLE: 'PAYMENT_PROVIDER_UNREACHABLE',

  // Server Errors (500)
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  DATABASE_ERROR: 'DATABASE_ERROR',
};

export default APIError
