import { Alert, Typography } from 'antd';
import { messageOf, requestIdOf } from '../lib/errors';

/** An error box with the server's message and the request id to quote when reporting it. */
export function ErrorAlert({ error, title }: { error: unknown; title?: string }) {
  const requestId = requestIdOf(error);
  return (
    <Alert
      type="error"
      showIcon
      title={title ?? messageOf(error)}
      description={
        <>
          {title ? <div>{messageOf(error)}</div> : null}
          {requestId ? (
            <Typography.Text type="secondary" copyable={{ text: requestId }}>
              Reference: {requestId}
            </Typography.Text>
          ) : null}
        </>
      }
    />
  );
}
