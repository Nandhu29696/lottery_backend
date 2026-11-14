import { currentDateTime } from '../../common/time.js';
import { exec, legacyRef, type Executor } from '../executor.js';
import type { AlertsRow, BannersRow, DisputesRow, NotificationsRow, SupportRequestsRow } from '../schema.generated.js';

/** banners, notifications, alerts, support_requests, contact_messages, disputes */

export const bannersRepository = {
  /** Banners whose date window contains `date` (PHP getBanners). */
  listActiveOn(date: string, trx?: Executor): Promise<BannersRow[]> {
    return exec(trx)<BannersRow>('banners').where('start_date', '<=', date).where('end_date', '>=', date).orderBy('id');
  },
};

export const notificationsRepository = {
  listUnread(userId: number, trx?: Executor): Promise<NotificationsRow[]> {
    return exec(trx)<NotificationsRow>('notifications')
      .where({ user_id: legacyRef(userId), read_status: 0 })
      .orderBy('id', 'desc');
  },

  async countUnread(userId: number, trx?: Executor): Promise<number> {
    const row = (await exec(trx)('notifications')
      .count({ n: '*' })
      .where({ user_id: legacyRef(userId), read_status: 0 })
      .first()) as { n: number | string } | undefined;
    return Number(row?.n ?? 0);
  },

  markAllRead(userId: number, trx?: Executor): Promise<number> {
    return exec(trx)('notifications')
      .where({ user_id: legacyRef(userId), read_status: 0 })
      .update({ read_status: 1 });
  },

  async createMany(userIds: number[], title: string, message: string, trx?: Executor): Promise<void> {
    if (!userIds.length) return;
    const sentDate = currentDateTime();
    await exec(trx)('notifications').insert(
      userIds.map((id) => ({ user_id: legacyRef(id), title, message, read_status: 0, sent_date: sentDate })),
    );
  },
};

export const supportRepository = {
  async create(userId: number, message: string, trx?: Executor): Promise<number> {
    const [id] = await exec(trx)('support_requests').insert({
      user_id: userId,
      message,
      created_at: currentDateTime(),
      is_read: '0',
    });
    return Number(id);
  },

  list(trx?: Executor): Promise<SupportRequestsRow[]> {
    return exec(trx)<SupportRequestsRow>('support_requests').orderBy('id', 'desc');
  },
};

export const alertsRepository = {
  list(trx?: Executor): Promise<AlertsRow[]> {
    return exec(trx)<AlertsRow>('alerts').orderBy('id', 'desc');
  },
};

export const disputesRepository = {
  list(trx?: Executor): Promise<DisputesRow[]> {
    return exec(trx)<DisputesRow>('disputes').orderBy('id', 'desc');
  },
};
