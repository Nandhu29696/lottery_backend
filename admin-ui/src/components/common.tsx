import { Form, Modal, Select, TimePicker, type FormInstance, type SelectProps } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useState, type ReactNode } from 'react';
import { useApi } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import { isAgent } from '../auth/identity';
import { applyFieldErrors } from '../lib/errors';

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
  useEffect(() => {
    if (props.open) {
      form.resetFields();
      if (props.initialValues) form.setFieldsValue(props.initialValues as never);
    }
  }, [props.open, props.initialValues, form]);

  const submit = async () => {
    const values = await form.validateFields();
    setBusy(true);
    try {
      await props.onSubmit(values);
      props.onClose();
    } catch (error) {
      applyFieldErrors(form, error);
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
