import { App } from 'antd';
import type { ReactNode } from 'react';
import { messageOf } from '../lib/errors';

/**
 * Confirmation for actions that move money or cannot be undone (declare a result,
 * accept a deposit, pay out …). The dialog stays open while the action runs and
 * shows the server's answer; an HTTP 202 "sent for approval" is reported as such.
 */
export function useConfirm() {
  const { modal, message } = App.useApp();
  return (options: {
    title: string;
    content: ReactNode;
    okText?: string;
    danger?: boolean;
    action: () => Promise<{ status?: number } | void>;
    done?: string;
  }) =>
    modal.confirm({
      title: options.title,
      content: options.content,
      okText: options.okText ?? 'Confirm',
      okButtonProps: { danger: options.danger },
      onOk: async () => {
        try {
          const result = await options.action();
          if (result && result.status === 202) message.info('Sent to the super admin for approval');
          else message.success(options.done ?? 'Done');
        } catch (error) {
          message.error(messageOf(error));
          throw error; // keeps the dialog open
        }
      },
    });
}
