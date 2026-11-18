import { currentDateTime } from '../../common/time.js';
import { exec, legacyRef } from '../executor.js';
/** banners, notifications, alerts, support_requests, contact_messages, disputes */
export const bannersRepository = {
    /** Banners whose date window contains `date` (PHP getBanners). */
    listActiveOn(date, trx) {
        return exec(trx)('banners').where('start_date', '<=', date).where('end_date', '>=', date).orderBy('id');
    },
};
export const notificationsRepository = {
    listUnread(userId, trx) {
        return exec(trx)('notifications')
            .where({ user_id: legacyRef(userId), read_status: 0 })
            .orderBy('id', 'desc');
    },
    async countUnread(userId, trx) {
        const row = (await exec(trx)('notifications')
            .count({ n: '*' })
            .where({ user_id: legacyRef(userId), read_status: 0 })
            .first());
        return Number(row?.n ?? 0);
    },
    markAllRead(userId, trx) {
        return exec(trx)('notifications')
            .where({ user_id: legacyRef(userId), read_status: 0 })
            .update({ read_status: 1 });
    },
    async createMany(userIds, title, message, trx) {
        if (!userIds.length)
            return;
        const sentDate = currentDateTime();
        await exec(trx)('notifications').insert(userIds.map((id) => ({ user_id: legacyRef(id), title, message, read_status: 0, sent_date: sentDate })));
    },
};
export const supportRepository = {
    async create(userId, message, trx) {
        const [id] = await exec(trx)('support_requests').insert({
            user_id: userId,
            message,
            created_at: currentDateTime(),
            is_read: '0',
        });
        return Number(id);
    },
    list(trx) {
        return exec(trx)('support_requests').orderBy('id', 'desc');
    },
};
export const alertsRepository = {
    list(trx) {
        return exec(trx)('alerts').orderBy('id', 'desc');
    },
};
export const disputesRepository = {
    list(trx) {
        return exec(trx)('disputes').orderBy('id', 'desc');
    },
};
//# sourceMappingURL=engagement.repository.js.map