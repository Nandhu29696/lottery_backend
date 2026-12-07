/**
 * Masks sensitive values before they reach any log file.
 * Field names are compared case-insensitively and cover both the legacy
 * PHP/Android names (mobileNo, codeIFSC, addressUPI...) and database columns.
 */
const REDACTED = '[REDACTED]';
const SECRET_KEYS = new Set([
    'password',
    'otp',
    'otp_code',
    'token',
    'access_token',
    'accesstoken',
    'refresh_token',
    'refreshtoken',
    'authorization',
    'cookie',
    'set-cookie',
    'secret',
    'api_key',
    'apikey',
    'account_no',
    'accountno',
    'ifsc_code',
    'codeifsc',
    'upi_address',
    'addressupi',
    'upi_id',
    'upiid',
    'transactionid',
    'payment_proof',
].map((key) => key.toLowerCase()));
// Kept partially visible (last 4 characters) so support can still trace a user.
const PARTIAL_KEYS = new Set(['mobile', 'mobileno', 'mobile_number', 'phone', 'email', 'email_id', 'emailid'].map((key) => key.toLowerCase()));
// Any key that CONTAINS one of these is a secret too (currentPassword, newPassword,
// password_hash, generatedPassword, resetToken, clientSecret...). Yes/no flags such as
// mustChangePassword stay readable: only text and number values are hidden.
const SECRET_KEY_PARTS = /password|passwd|token|secret/i;
function isSecretKey(name, value) {
    if (SECRET_KEYS.has(name))
        return true;
    return SECRET_KEY_PARTS.test(name) && (typeof value === 'string' || typeof value === 'number');
}
export const SENSITIVE_SQL_PATTERN = /password|otp|token|account_no|ifsc|upi_address|upi_id|transactionid/i;
function maskPartial(value) {
    const text = String(value);
    if (text.length <= 4)
        return '****';
    return `${'*'.repeat(text.length - 4)}${text.slice(-4)}`;
}
export function redact(value, depth = 0) {
    if (value === null || value === undefined || depth > 8)
        return value;
    if (Array.isArray(value))
        return value.map((item) => redact(item, depth + 1));
    if (typeof value !== 'object')
        return value;
    if (Buffer.isBuffer(value))
        return `[Buffer ${value.length} bytes]`;
    const output = {};
    for (const [key, item] of Object.entries(value)) {
        const name = key.toLowerCase();
        if (isSecretKey(name, item))
            output[key] = REDACTED;
        else if (PARTIAL_KEYS.has(name) && item !== null && item !== undefined && item !== '')
            output[key] = maskPartial(item);
        else
            output[key] = redact(item, depth + 1);
    }
    return output;
}
/** Redacts and caps the serialized size of a payload. */
export function redactAndTruncate(value, maxChars) {
    if (value === undefined)
        return undefined;
    const safe = redact(value);
    const text = typeof safe === 'string' ? safe : JSON.stringify(safe);
    if (text === undefined)
        return undefined;
    if (text.length <= maxChars)
        return safe;
    return `${text.slice(0, maxChars)}…[truncated ${text.length - maxChars} chars]`;
}
/** Pino `redact` paths: a second safety net for objects logged directly. */
export const PINO_REDACT_PATHS = [
    'password',
    'otp',
    'token',
    'authorization',
    '*.password',
    '*.otp',
    '*.token',
    '*.authorization',
    'headers.authorization',
    'headers.cookie',
];
//# sourceMappingURL=redact.js.map