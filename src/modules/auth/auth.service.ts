import { db } from '../../db/knex.js';
import {
  assertCustomerApproved,
  customerApprovalStatus,
  recordCustomerSignup,
} from '../accounts/account-approval.service.js';
import { AppError, conflict } from '../../common/errors.js';
import { currentDateTime } from '../../common/time.js';
import { staffUsersRepository } from '../../db/repositories/access.repository.js';
import { adminRepository, agentsRepository, usersRepository } from '../../db/repositories/identity.repository.js';
import { accessOf, type RoleRef } from '../access/access.service.js';
import { withTransaction } from '../../db/transaction.js';
import { logActivity } from '../../logging/activity.js';
import { issueOtp, verifyOtp, type IssuedOtp } from './otp.service.js';
import { burnPasswordCheck, verifyBcrypt, verifyMd5 } from './passwords.js';
import { issueTokens, type Principal, type Role, type SubjectType, type TokenPair } from './tokens.service.js';

export function maskMobile(mobile: string): string {
  return mobile.length <= 4 ? '****' : `${'*'.repeat(mobile.length - 4)}${mobile.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Customers (OTP)
// ---------------------------------------------------------------------------

export interface SignupInput {
  name: string;
  mobile: string;
  referralCode?: string | null;
}

/**
 * Creates the customer (agent linked through the referral code; an unknown
 * code is ignored, as in PHP) and sends a signup OTP.
 */
export async function signupCustomer(input: SignupInput): Promise<{ userId: number; otp: IssuedOtp }> {
  const userId = await withTransaction(
    async (trx) => {
      if (await usersRepository.findByMobile(input.mobile, trx)) {
        throw conflict('MOBILE_EXISTS', 'Mobile number already exists');
      }
      const referral = input.referralCode?.trim();
      const agent = referral ? await agentsRepository.findByReferralCode(referral, trx) : undefined;
      const id = await usersRepository.create(
        { user_name: input.name.trim(), mobileNo: input.mobile, agent_id: agent?.id ?? null },
        trx,
      );
      // approvals plan §2: a new customer waits for an admin when CUSTOMER_APPROVAL_REQUIRED is on
      await recordCustomerSignup(trx, id);
      return id;
    },
    { label: 'auth.signup' },
  );

  logActivity({
    action: 'auth.signup',
    actor: { type: 'customer', id: userId },
    entity: { type: 'users', id: userId },
    details: { mobile: input.mobile, referralCode: input.referralCode ?? null },
  });
  const otp = await issueOtp(input.mobile, 'signup');
  return { userId, otp };
}

/** Sends a login OTP to an existing customer. */
export async function requestCustomerOtp(mobile: string): Promise<{ userId: number; otp: IssuedOtp }> {
  const user = await usersRepository.findByMobile(mobile);
  if (!user) {
    logActivity({ action: 'auth.otp.login.send', status: 'failure', details: { mobile, reason: 'unknown_user' } });
    throw new AppError(404, 'USER_NOT_FOUND', 'User does not exist');
  }
  await assertCustomerApproved(user.id);
  const otp = await issueOtp(mobile, 'login');
  return { userId: user.id, otp };
}

export interface CustomerSession extends TokenPair {
  user: { id: number; name: string; mobile: string; agentId: number | null };
}

/** Verifies the OTP and opens a session. */
export async function verifyCustomerOtp(
  mobile: string,
  code: string,
  deviceId?: string | null,
): Promise<CustomerSession> {
  const user = await usersRepository.findByMobile(mobile);
  if (!user) throw new AppError(401, 'INVALID_OTP', 'Invalid OTP');
  await verifyOtp(mobile, code);
  await assertCustomerApproved(user.id);

  const tokens = await issueTokens({ type: 'customer', id: user.id, role: 'customer' }, deviceId);
  logActivity({ action: 'auth.login.customer', actor: { type: 'customer', id: user.id } });
  return {
    ...tokens,
    user: { id: user.id, name: user.user_name, mobile: user.mobileNo, agentId: user.agent_id ?? null },
  };
}

// ---------------------------------------------------------------------------
// Staff (admin panel users and agents)
// ---------------------------------------------------------------------------

export interface StaffIdentity {
  type: 'admin' | 'staff' | 'agent';
  id: number;
  name: string;
  /** Coarse token role (kept for existing clients): super_admin / admin / staff / agent. */
  role: Role;
  /** Admin-panel roles and permissions (phase A1); empty for agents. */
  roles: RoleRef[];
  permissions: string[];
  /** Staff accounts created or reset by the super admin must choose their own password. */
  mustChangePassword: boolean;
}

export interface StaffSession extends TokenPair {
  staff: StaffIdentity;
}

const adminRole = (role: number): Role => (role === 1 ? 'super_admin' : 'admin');

/** Roles and permissions of an admin / staff principal for login and session responses. */
export async function staffIdentity(principal: Principal, name: string, mustChangePassword = false) {
  const access = await accessOf(principal);
  return {
    type: principal.type as StaffIdentity['type'],
    id: principal.id,
    name,
    role: principal.role,
    roles: access?.roles ?? [],
    permissions: access?.permissions ?? [],
    mustChangePassword,
  } satisfies StaffIdentity;
}

/**
 * Same order as the PHP Login controller — admin table first, then active
 * agents — with the Node-only staff accounts (manager, finance) in between.
 */
export async function loginStaff(username: string, password: string, deviceId?: string | null): Promise<StaffSession> {
  const admin = await adminRepository.findByUsername(username);
  // Admin passwords stay MD5 (read-only). Upgrading them to bcrypt on login changes
  // stored data and the PHP panel could no longer verify them — needs approval (plan D10).
  if (admin && verifyMd5(password, admin.password)) {
    const principal: Principal = { type: 'admin', id: admin.id, role: adminRole(admin.role) };
    const tokens = await issueTokens(principal, deviceId);
    logActivity({ action: 'auth.login.admin', actor: { type: 'admin', id: admin.id } });
    return { ...tokens, staff: await staffIdentity(principal, admin.username) };
  }

  const staff = await staffUsersRepository.findByUsername(username);
  if (staff?.status === 'active' && (await verifyBcrypt(password, staff.password_hash))) {
    const principal: Principal = { type: 'staff', id: staff.id, role: 'staff' };
    const tokens = await issueTokens(principal, deviceId);
    await staffUsersRepository.update(staff.id, { last_login_at: currentDateTime() });
    logActivity({ action: 'auth.login.staff_user', actor: { type: 'staff', id: staff.id } });
    return { ...tokens, staff: await staffIdentity(principal, staff.name, Boolean(staff.must_change_password)) };
  }

  const agent = await agentsRepository.findActiveByUsername(username);
  if (agent && (await verifyBcrypt(password, agent.password))) {
    const tokens = await issueTokens({ type: 'agent', id: agent.id, role: 'agent' }, deviceId);
    logActivity({ action: 'auth.login.agent', actor: { type: 'agent', id: agent.id } });
    return {
      ...tokens,
      staff: {
        type: 'agent',
        id: agent.id,
        name: agent.name,
        role: 'agent',
        roles: [],
        permissions: [],
        mustChangePassword: false,
      },
    };
  }

  if (!admin && !staff && !agent) await burnPasswordCheck(password);
  logActivity({ action: 'auth.login.staff', status: 'failure', details: { username } });
  throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
}

/** Re-reads a subject when refreshing tokens; null = no longer allowed to log in. */
export async function resolvePrincipal(type: SubjectType, id: number): Promise<Principal | null> {
  if (type === 'customer') {
    if (!(await usersRepository.findById(id))) return null;
    return (await customerApprovalStatus(id)) === 'approved' ? { type, id, role: 'customer' } : null;
  }
  if (type === 'agent') {
    const agent = await agentsRepository.findById(id);
    return agent?.status === 'active' ? { type, id, role: 'agent' } : null;
  }
  if (type === 'staff') {
    const staff = await staffUsersRepository.findById(id);
    return staff?.status === 'active' ? { type, id, role: 'staff' } : null;
  }
  if (type === 'shop') {
    const shop = await db('api_shops').where('id', id).first();
    return shop?.status === 1 ? { type, id, role: 'shop' } : null;
  }
  const admin = await adminRepository.findById(id);
  return admin ? { type, id, role: adminRole(admin.role) } : null;
}
