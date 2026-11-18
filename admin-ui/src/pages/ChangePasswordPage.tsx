import { Alert, App, Button, Card, Form, Input, Typography } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { applyFieldErrors, messageOf } from '../lib/errors';

interface Values {
  currentPassword: string;
  newPassword: string;
  confirm: string;
}

/** Own password. Required right after the first sign-in of a new or reset staff account. */
export function ChangePasswordPage() {
  const { identity, acceptToken, reload } = useAuth();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm<Values>();
  const [busy, setBusy] = useState(false);
  const first = identity?.mustChangePassword === true;

  const submit = async (values: Values) => {
    setBusy(true);
    try {
      const { data } = await api<{ accessToken: string }>('/auth/staff/password', {
        method: 'POST',
        body: { currentPassword: values.currentPassword, newPassword: values.newPassword },
      });
      acceptToken(data.accessToken); // other sessions ended; this one continues with a new token
      await reload();
      message.success('Password changed');
      navigate('/', { replace: true });
    } catch (error) {
      // field problems (wrong current password, weak new one) show under the fields
      if (!applyFieldErrors(form, error)) message.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="panel-card" variant="borderless" style={{ maxWidth: 480 }}>
      <Typography.Title level={4}>Change password</Typography.Title>
      {first ? (
        <Alert
          type="warning"
          showIcon
          title="Choose your own password before you continue."
          style={{ marginBottom: 16 }}
        />
      ) : null}
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false}>
        <Form.Item name="currentPassword" label="Current password" rules={[{ required: true }]}>
          <Input.Password autoComplete="current-password" />
        </Form.Item>
        <Form.Item
          name="newPassword"
          label="New password"
          extra="At least 10 characters, with a letter and a digit."
          rules={[
            { required: true },
            { min: 10, message: 'At least 10 characters' },
            { pattern: /[A-Za-z]/, message: 'Use at least one letter' },
            { pattern: /\d/, message: 'Use at least one digit' },
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="confirm"
          label="New password again"
          dependencies={['newPassword']}
          rules={[
            { required: true },
            ({ getFieldValue }) => ({
              validator: (_, value) =>
                !value || value === getFieldValue('newPassword')
                  ? Promise.resolve()
                  : Promise.reject(new Error('The two passwords are different')),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={busy}>
          Change password
        </Button>
      </Form>
    </Card>
  );
}
