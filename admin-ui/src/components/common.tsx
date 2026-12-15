import { Form, Modal, Select, TimePicker, type FormInstance, type SelectProps } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { isAgent } from '../auth/identity';
import { applyFieldErrors } from '../lib/errors';
import { ErrorAlert } from './ErrorAlert';

// ------------------------------------------------------------------ page header

/** Description and actions above a screen (the title is in the top bar). */
export function PageHeader({ description, actions }: { description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div className="page-header-text">{description}</div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </div>
  );
}

// ------------------------------------------------------------------ form dialog

/**
 * A dialog with a form. `onSubmit` returns a promise; server field errors (422)
 * appear under the fields, other errors are shown by the mutation hook.
 */
export function FormModal<T extends object>(props: {
  open: boolean;
  title: string;
  okText?: string;
  initialValues?: Partial<T>;
  onSubmit: (values: T) => Promise<unknown>;
  onClose: () => void;
  width?: number;
  children: (form: FormInstance<T>) => ReactNode;
}) {
  const [form] = Form.useForm<T>();
  const [busy, setBusy] = useState(false);
  // a refusal that is not about one field (e.g. 409, 500) is shown in the dialog, never lost
  const [formError, setFormError] = useState<unknown>(null);
  // Fill the form when the dialog opens, and when its initial values change while nothing has been
  // typed yet (they may arrive after opening). Callers often pass a new object on every render, so
  // comparing by content keeps a re-render of the page from wiping what the user entered
  // (owner 2026-12-14: the location price form lost its choices on every change).
  const initialKey = JSON.stringify(props.initialValues ?? null);
  const wasOpen = useRef(false);
  const lastKey = useRef(initialKey);
  useEffect(() => {
    const opening = props.open && !wasOpen.current;
    const changed = props.open && initialKey !== lastKey.current && !form.isFieldsTouched();
    wasOpen.current = props.open;
    lastKey.current = initialKey;
    if (opening) setFormError(null);
    if (opening || changed) {
      form.resetFields();
      if (props.initialValues) form.setFieldsValue(props.initialValues as never);
    }
  }, [props.open, initialKey, form]);

  const submit = async () => {
    const values = await form.validateFields();
    setBusy(true);
    setFormError(null);
    try {
      await props.onSubmit(values);
      props.onClose();
    } catch (error) {
      if (!applyFieldErrors(form, error)) setFormError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={props.open}
      title={props.title}
      okText={props.okText ?? 'Save'}
      onOk={submit}
      confirmLoading={busy}
      onCancel={props.onClose}
      destroyOnHidden
      width={props.width ?? 520}
    >
      {formError ? (
        <div style={{ marginTop: 12 }}>
          <ErrorAlert error={formError} />
        </div>
      ) : null}
      <Form form={form} layout="vertical" requiredMark={false} style={{ marginTop: 12 }}>
        {props.children(form)}
      </Form>
    </Modal>
  );
}

// ------------------------------------------------------------------ brand picker

export interface Category {
  id: number;
  kind: 'digits' | 'kubera' | 'state';
  name: string;
}

/** Lottery brands (sub-categories) of one kind. */
export function useBrands(kind?: Category['kind']) {
  const { identity } = useAuth();
  // agents cannot read the admin list; the public app list (id and name) of one kind is enough for them
  const agent = isAgent(identity);
  return useApi<Category[]>(
    agent ? '/categories' : '/admin/categories',
    agent ? { category: kind ?? 'digits' } : kind ? { kind } : undefined,
    { staleTime: 60_000 },
  );
}

export function BrandSelect({
  kind,
  allowAll,
  ...rest
}: { kind: Category['kind']; allowAll?: boolean } & Omit<SelectProps<number>, 'options'>) {
  const brands = useBrands(kind);
  const options = [
    ...(allowAll ? [{ value: 0, label: 'All lotteries' }] : []),
    ...(brands.data?.data ?? []).map((b) => ({ value: b.id, label: b.name })),
  ];
  return <Select<number> placeholder="Choose a lottery" loading={brands.isLoading} options={options} {...rest} />;
}

// ------------------------------------------------------------------ time field

/** "13:05:00" ⇄ dayjs for antd's TimePicker (shown as 01:05 PM). */
export const toTime = (value: string | null | undefined): Dayjs | null =>
  value ? dayjs(`2000-01-01T${value.length === 5 ? `${value}:00` : value}`) : null;
export const fromTime = (value: Dayjs | null | undefined) => (value ? value.format('HH:mm:00') : undefined);
export const toDate = (value: string | null | undefined): Dayjs | null => (value ? dayjs(value) : null);
export const fromDate = (value: Dayjs | null | undefined) => (value ? value.format('YYYY-MM-DD') : undefined);

export function TimeField(props: { value?: Dayjs | null; onChange?: (v: Dayjs | null) => void }) {
  return (
    <TimePicker
      use12Hours
      format="hh:mm A"
      minuteStep={1}
      needConfirm={false}
      style={{ width: '100%' }}
      value={props.value}
      onChange={(v) => props.onChange?.(v)}
    />
  );
}
