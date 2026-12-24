export type RequestInput = {
  item_id: string;
  quantity: number;
  coffee_choice: 'blend' | 'specialty' | null;
  note: string;
};
export type RequestEditLine =
  | RequestInput
  | (Pick<RequestInput, 'quantity' | 'note'> & { line_id: string });

export type SavedRequestLine = RequestInput & {
  id: string;
  name: string;
  shop: string;
  unit_price: string;
  unavailable_quantity: number;
  unavailable: boolean;
};

export type RequestSummary = {
  id: string;
  revision: number;
  lines: SavedRequestLine[];
  estimated_total: string;
};
export type ItemValues = {
  name: string;
  kind: 'coffee' | 'other';
  price: string | null;
  blend_price: string | null;
  specialty_price: string | null;
  available: boolean;
  retired: boolean;
};
export type MenuItem = ItemValues & {
  id: string;
  position: number;
  favourite_position?: number | null;
};
export type ShopMenu = { id: string; name: string; items: MenuItem[] };
type RequestLineDetails = Pick<
  SavedRequestLine,
  | 'shop'
  | 'name'
  | 'coffee_choice'
  | 'note'
  | 'quantity'
  | 'unavailable_quantity'
>;
export type ShoppingGroup = RequestLineDetails & {
  item_id: string;
  unavailable_quantity: number;
  collect_quantity: number;
  contributions: {
    request_id: string;
    name: string;
    quantity: number;
    unavailable_quantity: number;
    collect_quantity: number;
    lines: {
      id: string;
      name: string;
      quantity: number;
      unavailable_quantity: number;
      collect_quantity: number;
    }[];
    submitted_names: Record<string, number>;
  }[];
};
export type RunHistoryCursor = { before_ended_at: string; before_id: string };
export type OfficeRun = {
  // Fixed when the run is announced; absent means the legacy draft-and-note workflow.
  request_cards?: boolean;
  id: string;
  runner_id: string | null;
  runner_name: string;
  title: string;
  status: 'accepting' | 'shopping' | 'collected' | 'cancelled';
  created_at: string;
  closes_at: string;
  duration_minutes: number;
  revision: number;
  cancelled_reason: string | null;
  ended_at: string | null;
  shopping?: ShoppingGroup[];
};
export type RunHistoryPage = {
  runs: OfficeRun[];
  next_cursor: RunHistoryCursor | null;
};
export type RunDetail = {
  run: OfficeRun;
  shopping: ShoppingGroup[] | null;
  requests:
    | {
        id: string;
        name: string;
        lines: (RequestLineDetails & { id: string; unit_price: string })[];
      }[]
    | null;
};

export type Account = {
  id: string;
  email: string;
  display_name: string;
  is_administrator: boolean;
  is_menu_maintainer: boolean;
};
export type Colleague = Account & { membership_active?: boolean };
export type Permissions = Pick<
  Account,
  'is_administrator' | 'is_menu_maintainer'
>;
export type Handoff = {
  colleague: Account;
  temporary_password: string;
  expires_at: string;
};
export type Identity = {
  account: Account;
  csrf_token: string;
  requires_password_setup?: boolean;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    credentials: 'same-origin',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      body.detail || 'Could not reach the office. Try again.',
      response.headers.get('X-Error-Code') ?? undefined,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

function changeRun(
  csrf: string,
  run: OfficeRun,
  action: 'deadline' | 'close' | 'cancel' | 'collect',
  values = {},
) {
  return request<OfficeRun>(`/office/runs/${run.id}/${action}`, {
    method: action === 'deadline' ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify({ revision: run.revision, ...values }),
  });
}

export const api = {
  pushStatus: () =>
    request<import('@/notifications/Notifications/Notifications').PushStatus>(
      '/notifications',
    ),
  pushPreferences: (
    csrf: string,
    values: import('@/notifications/Notifications/Notifications').Categories,
  ) =>
    request('/notifications/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(values),
    }),
  pushRegister: (csrf: string, values: PushSubscriptionJSON) =>
    request('/notifications/device', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ endpoint: values.endpoint, keys: values.keys }),
    }),
  pushRemove: (csrf: string) =>
    request('/notifications/device', {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrf },
    }),
  ownRequest: (id: string) =>
    request<RequestSummary | null>(`/office/runs/${id}/request`),
  submitRequest: (csrf: string, id: string, lines: RequestInput[]) =>
    request<RequestSummary>(`/office/runs/${id}/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ lines }),
    }),
  editRequest: (
    csrf: string,
    runId: string,
    saved: RequestSummary,
    lines: RequestEditLine[],
  ) =>
    request<RequestSummary>(`/office/runs/${runId}/request/${saved.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ revision: saved.revision, lines }),
    }),
  withdrawRequest: (csrf: string, runId: string, saved: RequestSummary) =>
    request<void>(
      `/office/runs/${runId}/request/${saved.id}?revision=${saved.revision}`,
      { method: 'DELETE', headers: { 'X-CSRF-Token': csrf } },
    ),
  activeRun: () => request<OfficeRun | null>('/office/runs/active'),
  runHistory: (cursor?: RunHistoryCursor) => {
    const query = cursor ? `?${new URLSearchParams(cursor).toString()}` : '';
    return request<RunHistoryPage>(`/office/runs/history${query}`);
  },
  runDetail: (id: string) =>
    request<RunDetail>(`/office/runs/${encodeURIComponent(id)}`),
  announceRun: (csrf: string, duration_minutes: number) =>
    request<OfficeRun>('/office/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ duration_minutes }),
    }),
  changeDeadline: (csrf: string, run: OfficeRun, duration_minutes: number) =>
    changeRun(csrf, run, 'deadline', { duration_minutes }),
  closeRun: (csrf: string, run: OfficeRun) => changeRun(csrf, run, 'close'),
  collectRun: (csrf: string, run: OfficeRun) => changeRun(csrf, run, 'collect'),
  setUnavailableQuantity: (
    csrf: string,
    run: OfficeRun,
    requestId: string,
    lineId: string,
    quantity: number,
  ) =>
    request<OfficeRun>(
      `/office/runs/${run.id}/requests/${requestId}/lines/${lineId}/unavailable`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ revision: run.revision, quantity }),
      },
    ),
  cancelRun: (csrf: string, run: OfficeRun, reason?: string) =>
    changeRun(csrf, run, 'cancel', { reason }),
  menus: () => request<ShopMenu[]>('/office/menus'),
  watchMenus: (onChange: () => void) => {
    const source = new EventSource('/api/office/menus/events');
    source.addEventListener('menu', onChange);
    return () => source.close();
  },
  saveMenuItem: (
    csrf: string,
    shop: string,
    id: string | undefined,
    values: ItemValues,
  ) =>
    request<MenuItem>(`/office/menus/${shop}/items${id ? `/${id}` : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(values),
    }),
  curateFavourites: (csrf: string, ids: string[]) =>
    request<void>('/office/menus/favourites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ ids }),
    }),
  reorderMenu: (csrf: string, shop: string, ids: string[]) =>
    request<void>(`/office/menus/${shop}/items/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ ids }),
    }),
  saveProfile: (csrf: string, display_name: string) =>
    request<Account>('/account/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ display_name }),
    }),
  changePassword: (csrf: string, current_password: string, password: string) =>
    request<void>('/account/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ current_password, password }),
    }),
  resetCredentials: (csrf: string, id: string, email?: string) =>
    request<Handoff>(`/office/colleagues/${id}/reset-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ email }),
    }),
  csrf: () => request<{ csrf_token: string }>('/auth/csrf'),
  colleagues: () => request<Colleague[]>('/office/colleagues'),
  leaveOffice: (csrf: string) =>
    request<void>('/office/membership/leave', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    }),
  changeMembership: (csrf: string, id: string, action: 'remove' | 'restore') =>
    request<Colleague>(`/office/colleagues/${id}/${action}`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    }),
  deleteAccount: (csrf: string, id: string) =>
    request<void>(`/office/colleagues/${id}/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ request_confirmed: true }),
    }),
  createColleague: (
    csrf: string,
    values: Permissions & { email: string; display_name: string },
  ) =>
    request<Handoff>('/office/colleagues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(values),
    }),
  permissions: (csrf: string, id: string, values: Partial<Permissions>) =>
    request<Account>(`/office/colleagues/${id}/permissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(values),
    }),
  setupPassword: (csrf: string, password: string) =>
    request<void>('/auth/setup-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ password }),
    }),
  session: () => request<Identity>('/auth/session'),
  home: () => request<{ active_run: null; history: [] }>('/office/home'),
  async login(email: string, password: string) {
    const { csrf_token } = await request<{ csrf_token: string }>('/auth/csrf');
    return request<Identity>('/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf_token,
      },
      body: JSON.stringify({ email, password }),
    });
  },
  logout: (csrf: string) =>
    request<void>('/auth/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    }),
};
