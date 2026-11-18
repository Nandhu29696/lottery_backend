import { env, isProduction } from '../../config/env.js';
import { loggers, logger } from '../../logging/logger.js';
export class SmsDeliveryError extends Error {
    constructor(message) {
        super(message);
        this.name = 'SmsDeliveryError';
    }
}
/** Keeps the last codes in memory so automated tests can complete the OTP flow. */
const recentConsoleCodes = new Map();
export function lastConsoleOtp(mobile) {
    return recentConsoleCodes.get(mobile);
}
const consoleProvider = {
    name: 'console',
    async sendOtp(mobile, code) {
        if (recentConsoleCodes.size > 1000)
            recentConsoleCodes.clear();
        recentConsoleCodes.set(mobile, code);
        // Message text, not a field, so redaction does not hide the code in development.
        loggers.app.info({ provider: 'console', mobile }, `DEV OTP for ${mobile}: ${code}`);
    },
};
const authkeyProvider = {
    name: 'authkey',
    async sendOtp(mobile, code) {
        const url = new URL(env.AUTHKEY_BASE_URL);
        url.search = new URLSearchParams({
            authkey: env.AUTHKEY_API_KEY,
            mobile,
            country_code: env.AUTHKEY_COUNTRY_CODE,
            sid: env.AUTHKEY_SID,
            otp: code,
        }).toString();
        const started = Date.now();
        let response;
        try {
            response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(env.SMS_TIMEOUT_MS) });
        }
        catch (error) {
            loggers.app.error({ provider: 'authkey', err: error, durationMs: Date.now() - started }, 'SMS request failed');
            throw new SmsDeliveryError('Could not send OTP, please try again');
        }
        if (!response.ok) {
            loggers.app.error({ provider: 'authkey', status: response.status }, 'SMS provider rejected the request');
            throw new SmsDeliveryError('Could not send OTP, please try again');
        }
        loggers.app.info({ provider: 'authkey', durationMs: Date.now() - started }, 'OTP SMS sent');
    },
};
function selectProvider() {
    if (env.SMS_PROVIDER === 'authkey') {
        if (!env.AUTHKEY_API_KEY || !env.AUTHKEY_SID) {
            throw new Error('SMS_PROVIDER=authkey requires AUTHKEY_API_KEY and AUTHKEY_SID');
        }
        return authkeyProvider;
    }
    if (isProduction)
        logger.warn('SMS_PROVIDER=console in production: OTPs are only written to the log');
    return consoleProvider;
}
export const smsProvider = selectProvider();
//# sourceMappingURL=sms.js.map