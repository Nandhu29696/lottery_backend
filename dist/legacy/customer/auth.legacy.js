import { Router } from 'express';
import { AppError } from '../../common/errors.js';
import { sendLegacy } from '../../common/response.js';
import { env } from '../../config/env.js';
import { otpLimiter } from '../../middleware/rate-limit.js';
import { requestCustomerOtp, signupCustomer } from '../../modules/auth/auth.service.js';
/**
 * Drop-in replacements for the PHP Auth controller's `login` and `signup`
 * (customer app, Retrofit form posts). Field names, messages, key order and
 * string types match the PHP responses.
 *
 * The current app compares the OTP on the device (plan D1), so the OTP is
 * returned while LEGACY_RETURN_OTP=true. It is also stored server-side, so
 * /api/v1/auth/customer/otp/verify works with the same code.
 */
export const legacyAuthRouter = Router();
const text = (value) => (typeof value === 'string' ? value.trim() : '');
// PHP: login() — POST mobile_number
legacyAuthRouter.all('/login', otpLimiter, async (req, res) => {
    const mobile = text(req.body?.mobile_number);
    if (!mobile) {
        sendLegacy(res, { status: '0', message: 'Mobile number is required' });
        return;
    }
    let result;
    try {
        result = await requestCustomerOtp(mobile);
    }
    catch (error) {
        if (error instanceof AppError && error.code === 'USER_NOT_FOUND') {
            sendLegacy(res, { status: '0', message: 'User does not exist' });
            return;
        }
        throw error;
    }
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Logged in',
        ...(env.LEGACY_RETURN_OTP ? { otp: result.otp.code } : {}),
        user_id: String(result.userId),
    });
});
// PHP: signup() — POST name, mobileNo, referralCode
legacyAuthRouter.all('/signup', otpLimiter, async (req, res) => {
    const name = text(req.body?.name);
    const mobile = text(req.body?.mobileNo);
    const referralCode = text(req.body?.referralCode);
    if (!name || !mobile) {
        sendLegacy(res, { status: '0', message: 'Missing required fields' });
        return;
    }
    // PHP accepts any 10 digits here (the app already enforces 6-9 as first digit).
    if (!/^[0-9]{10}$/.test(mobile)) {
        sendLegacy(res, { status: '0', message: 'Invalid mobile number. It must be 10 digits' });
        return;
    }
    let result;
    try {
        result = await signupCustomer({ name, mobile, referralCode: referralCode || null });
    }
    catch (error) {
        if (error instanceof AppError && error.code === 'MOBILE_EXISTS') {
            sendLegacy(res, { status: '0', message: 'Mobile number already exists' });
            return;
        }
        throw error;
    }
    sendLegacy(res, {
        status: '1',
        message: 'Successfully Registered',
        user_id: String(result.userId),
        ...(env.LEGACY_RETURN_OTP ? { otp: result.otp.code } : {}),
    });
});
//# sourceMappingURL=auth.legacy.js.map