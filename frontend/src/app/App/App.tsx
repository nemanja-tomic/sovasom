import { AnnouncementScreen } from '@/runs/AnnouncementScreen/AnnouncementScreen';
import { ShoppingRedirect } from '@/runs/ShoppingRedirect/ShoppingRedirect';
import { RequestScreen } from '@/requests/RequestScreen/RequestScreen';
import { RunHistory, RunDetails } from '@/runs/RunScreens/RunScreens';
import { useScreen } from '@/shared/navigation/navigation';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { PushNotice } from '@/app/PushNotice/PushNotice';
import { Notifications } from '@/notifications/Notifications/Notifications';
import {
  inspectPush,
  enablePush,
  disablePush,
} from '@/notifications/push/push';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/design-system/Button/Button';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { api, ApiError, type Handoff, type Identity } from '@/shared/api/api';
import { Menus } from '@/menus/Menus/Menus';
import { Profile } from '@/profile/Profile/Profile';
import { PasswordSetup } from '@/auth/PasswordSetup/PasswordSetup';
import { Colleagues } from '@/colleagues/Colleagues/Colleagues';
import { OfficeHome } from '@/office/OfficeHome/OfficeHome';
import { ScreenMessage } from '@/office/ScreenMessage/ScreenMessage';
import { SignIn } from '@/auth/SignIn/SignIn';
import { RunsPanel, type RunActions } from '@/runs/RunsPanel/RunsPanel';

type State = {
  page: 'loading' | 'signin' | 'home' | 'denied' | 'error' | 'setup';
  identity?: Identity;
  notice?: string;
};

export function App() {
  const screen = useScreen();
  const requestScreen = /^\/runs\/([^/?]+)\/request(\/edit)?$/.exec(
    screen.split('?')[0],
  );
  const shoppingRun = /^\/runs\/([^/?]+)\/shopping$/.exec(
    screen.split('?')[0],
  )?.[1];
  const selectedRun =
    /^\/runs\/([^/?]+)$/.exec(screen.split('?')[0])?.[1] ??
    new URLSearchParams(screen.split('?')[1]).get('run') ??
    undefined;
  const [credentialHandoff, setCredentialHandoff] = useState<Handoff>();
  const [handoffOwnerId, setHandoffOwnerId] = useState<string>();
  const [handoffEndsSession, setHandoffEndsSession] = useState(false);
  const [state, setState] = useState<State>({ page: 'loading' });
  useEffect(() => {
    if (!credentialHandoff) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [credentialHandoff]);
  if (
    credentialHandoff &&
    state.page === 'home' &&
    state.identity?.account.id !== handoffOwnerId
  ) {
    setCredentialHandoff(undefined);
  }
  const csrfToken = state.identity?.csrf_token;
  const runActions = useMemo<RunActions>(
    () => ({
      load: api.activeRun,
      history: api.runHistory,
      detail: api.runDetail,
      requests: (id: string) => ({
        menus: api.menus,
        watchMenus: api.watchMenus,
        load: () => api.ownRequest(id),
        submit: (lines) => api.submitRequest(csrfToken!, id, lines),
        edit: (saved, lines) => api.editRequest(csrfToken!, id, saved, lines),
        withdraw: (saved) => api.withdrawRequest(csrfToken!, id, saved),
      }),
      announce: (minutes: number) => api.announceRun(csrfToken!, minutes),
      changeDeadline: (run, minutes) =>
        api.changeDeadline(csrfToken!, run, minutes),
      close: (run) => api.closeRun(csrfToken!, run),
      collect: (run) => api.collectRun(csrfToken!, run),
      cancel: (run, reason) => api.cancelRun(csrfToken!, run, reason),
      setUnavailable: (run, requestId, lineId, quantity) =>
        api.setUnavailableQuantity(
          csrfToken!,
          run,
          requestId,
          lineId,
          quantity,
        ),
    }),
    [csrfToken],
  );
  useEffect(() => {
    if (state.page !== 'loading' && state.page !== 'home') return;
    let live = true;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const identity = await api.session();
        if (identity.requires_password_setup) {
          if (live) setState({ page: 'setup', identity });
          return;
        }
        await api.home();
        if (live) setState({ page: 'home', identity });
      } catch (error) {
        if (!live) return;
        if (error instanceof ApiError && error.status === 401) {
          setState((previous) => ({
            page: 'signin',
            notice:
              previous.page === 'home'
                ? 'Your session ended. Please sign in again.'
                : previous.notice,
          }));
        } else if (error instanceof ApiError && error.status === 403) {
          setState((previous) => ({
            ...previous,
            page: 'denied',
            notice: error.message,
          }));
        } else {
          setState((previous) =>
            previous.page === 'home'
              ? { ...previous, notice: 'Connection lost. Reconnecting…' }
              : { page: 'error' },
          );
        }
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 5000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [state.page]);

  async function signOut() {
    try {
      const identity = state.identity || (await api.csrf());
      await api.logout(identity.csrf_token);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    setState({ page: 'signin' });
  }

  const handoffScreen = credentialHandoff ? (
    <main className="page">
      <Postcard>
        <div className="stack">
          <h1>Private credential handoff</h1>
          <p>
            {handoffEndsSession
              ? 'Your sessions have ended. '
              : `Confirm ${credentialHandoff.colleague.display_name}’s identity outside the app before privately sharing this temporary password. `}
            Save this once-shown temporary password privately before continuing.
            It expires in 24 hours and must be replaced after signing in.
          </p>
          <p className="credential">{credentialHandoff.temporary_password}</p>
          <Button
            onClick={() => {
              setCredentialHandoff(undefined);
              if (handoffEndsSession) setState({ page: 'signin' });
            }}
          >
            I’ve saved it privately
          </Button>
        </div>
      </Postcard>
    </main>
  ) : null;
  if (credentialHandoff && (handoffEndsSession || state.page !== 'home'))
    return handoffScreen;
  if (state.page === 'signin')
    return (
      <SignIn
        notice={state.notice}
        onSubmit={async (email, password) => {
          const identity = await api.login(email, password);
          if (identity.requires_password_setup) {
            setState({ page: 'setup', identity });
            return;
          }
          await api.home();
          setState({ page: 'home', identity });
        }}
      />
    );
  if (state.page === 'setup' && state.identity)
    return (
      <PasswordSetup
        onSignOut={signOut}
        onSubmit={async (password) => {
          await api.setupPassword(state.identity!.csrf_token, password);
          setState({
            page: 'signin',
            notice: 'Personal password saved. Please sign in.',
          });
        }}
      />
    );
  if (state.page === 'home' && state.identity)
    return (
      <VisitDrafts
        key={state.identity.account.id}
        administrator={state.identity.account.is_administrator}
      >
        {credentialHandoff ? (
          handoffScreen
        ) : (
          <OfficeHome
            account={state.identity.account}
            notices={<PushNotice />}
            history={
              <RunHistory
                administrator={state.identity.account.is_administrator}
                load={api.runHistory}
              />
            }
            runs={
              <>
                {screen.split('?')[0] === '/runs/announce' ? (
                  <AnnouncementScreen
                    load={runActions.load}
                    announce={runActions.announce}
                  />
                ) : shoppingRun ? (
                  <ShoppingRedirect
                    key={shoppingRun}
                    id={shoppingRun}
                    load={runActions.detail}
                  />
                ) : requestScreen ? (
                  <RequestScreen
                    key={requestScreen[1]}
                    id={requestScreen[1]}
                    editing={!!requestScreen[2]}
                    actions={runActions}
                    onSaved={(notice) =>
                      setState((previous) => ({ ...previous, notice }))
                    }
                  />
                ) : selectedRun ? (
                  <RunDetails
                    id={selectedRun}
                    administrator={state.identity.account.is_administrator}
                    load={api.runDetail}
                  />
                ) : (
                  <RunsPanel
                    key={`${state.identity.account.id}:${state.identity.account.is_administrator}`}
                    accountId={state.identity.account.id}
                    administrator={state.identity.account.is_administrator}
                    actions={runActions}
                  />
                )}
              </>
            }
            onSignOut={signOut}
            notice={state.notice}
            menus={
              <Menus
                load={api.menus}
                curate={
                  state.identity.account.is_administrator ||
                  state.identity.account.is_menu_maintainer
                    ? (ids) =>
                        api.curateFavourites(state.identity!.csrf_token, ids)
                    : undefined
                }
                save={
                  state.identity.account.is_menu_maintainer
                    ? (shop, id, values) =>
                        api.saveMenuItem(
                          state.identity!.csrf_token,
                          shop,
                          id,
                          values,
                        )
                    : undefined
                }
                reorder={
                  state.identity.account.is_menu_maintainer
                    ? (shop, ids) =>
                        api.reorderMenu(state.identity!.csrf_token, shop, ids)
                    : undefined
                }
              />
            }
            profile={
              <>
                <Notifications
                  load={api.pushStatus}
                  inspect={inspectPush}
                  save={(values) =>
                    api.pushPreferences(state.identity!.csrf_token, values)
                  }
                  enable={(key) =>
                    enablePush(key, (value) =>
                      api.pushRegister(state.identity!.csrf_token, value),
                    )
                  }
                  disable={() =>
                    disablePush(() =>
                      api.pushRemove(state.identity!.csrf_token),
                    )
                  }
                />
                <Profile
                  account={state.identity.account}
                  leaveOffice={async () => {
                    await api.leaveOffice(state.identity!.csrf_token);
                    setState({
                      page: 'signin',
                      notice: 'You left the office.',
                    });
                  }}
                  saveName={async (name) => {
                    const account = await api.saveProfile(
                      state.identity!.csrf_token,
                      name,
                    );
                    setState((previous) => ({
                      ...previous,
                      identity: { ...state.identity!, account },
                    }));
                  }}
                  changePassword={async (current, password) => {
                    await api.changePassword(
                      state.identity!.csrf_token,
                      current,
                      password,
                    );
                    setState({
                      page: 'signin',
                      notice: 'Password changed. Please sign in.',
                    });
                  }}
                />
              </>
            }
            colleagues={
              state.identity.account.is_administrator ? (
                <Colleagues
                  load={api.colleagues}
                  onHandoff={(result) => {
                    setHandoffOwnerId(state.identity!.account.id);
                    setHandoffEndsSession(
                      result.colleague.id === state.identity!.account.id,
                    );
                    setCredentialHandoff(result);
                  }}
                  ownId={state.identity.account.id}
                  changeMembership={(id, action) =>
                    api.changeMembership(state.identity!.csrf_token, id, action)
                  }
                  deleteAccount={async (id) => {
                    await api.deleteAccount(state.identity!.csrf_token, id);
                    if (id === state.identity!.account.id) {
                      setState({
                        page: 'signin',
                        notice: 'Account permanently deleted.',
                      });
                    }
                  }}
                  reset={(id, email) =>
                    api.resetCredentials(state.identity!.csrf_token, id, email)
                  }
                  create={(values) =>
                    api.createColleague(state.identity!.csrf_token, values)
                  }
                  save={async (id, values) => {
                    const result = await api.permissions(
                      state.identity!.csrf_token,
                      id,
                      values,
                    );
                    if (id === state.identity!.account.id)
                      setState((previous) => ({
                        ...previous,
                        identity: { ...state.identity!, account: result },
                      }));
                    return result;
                  }}
                />
              ) : undefined
            }
          />
        )}
      </VisitDrafts>
    );
  if (state.page === 'denied')
    return (
      <ScreenMessage
        title="Office access unavailable"
        action="Sign out"
        onRetry={() => {
          void signOut().catch(() =>
            setState((previous) => ({
              ...previous,
              notice:
                'Could not sign out. Check your connection and try again.',
            })),
          );
        }}
      >
        {state.notice || 'Ask an office administrator about your membership.'}
      </ScreenMessage>
    );
  if (state.page === 'error')
    return (
      <ScreenMessage
        title="Couldn’t reach the office"
        onRetry={() => window.location.reload()}
      >
        Check your connection, then try again.
      </ScreenMessage>
    );
  return (
    <ScreenMessage title="Opening the office…">Just a moment.</ScreenMessage>
  );
}
