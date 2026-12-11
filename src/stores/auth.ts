import { defineStore } from 'pinia';
import { ref } from 'vue';
import { AUTH_SESSION_MODE } from '@/constants/auth';
import { getAuthService } from '@/services';
import type { LoginMethod } from '@/types/auth';
import { consumePendingOAuthProvider } from '@/utils/auth';

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(null);
  const username = ref<string | null>(null);
  const name = ref<string | null>(null);
  const email = ref<string | null>(null);
  const avatarUrl = ref<string | null>(null);
  const isAuthenticated = ref(false);
  const loginMethod = ref<LoginMethod | null>(null);

  // The in-flight or finished check of the session against the backend.
  let sessionCheck: Promise<void> | null = null;

  /**
   * Stores the signed-in user.
   * `authToken` is `null` when the session is kept in a cookie (`cookie` mode).
   */
  function setAuth(
    authToken: string | null,
    user: string,
    fullName?: string | null,
    userEmail?: string | null,
    avatarUrlParam?: string | null,
  ) {
    token.value = authToken;
    username.value = user;
    name.value = fullName ?? null;
    email.value = userEmail ?? null;
    avatarUrl.value = avatarUrlParam ?? null;
    isAuthenticated.value = true;

    // TEMPORARY: Using localStorage for token persistence
    // so that the login state is shared across all tabs in the same browser.
    // This is not the most secure approach as it's still vulnerable to XSS attacks.
    // This can be HttpOnly cookies or other secure storage mechanisms in the future.
    if (authToken) localStorage.setItem('auth_token', authToken);
    else localStorage.removeItem('auth_token');
    localStorage.setItem('username', user);
    if (fullName) localStorage.setItem('name', fullName);
    else localStorage.removeItem('name');
    if (userEmail) localStorage.setItem('email', userEmail);
    else localStorage.removeItem('email');
    if (avatarUrlParam) localStorage.setItem('avatar_url', avatarUrlParam);
    else localStorage.removeItem('avatar_url');
  }

  function setLoginMethod(method: LoginMethod) {
    loginMethod.value = method;
    localStorage.setItem('auth_method', method);
  }

  function clearAuth() {
    token.value = null;
    username.value = null;
    name.value = null;
    email.value = null;
    avatarUrl.value = null;
    isAuthenticated.value = false;
    loginMethod.value = null;

    // Clear authentication data from localStorage.
    localStorage.removeItem('auth_token');
    localStorage.removeItem('username');
    localStorage.removeItem('name');
    localStorage.removeItem('email');
    localStorage.removeItem('avatar_url');
    localStorage.removeItem('auth_method');
  }

  function initAuth() {
    const storedToken = localStorage.getItem('auth_token');
    const storedUsername = localStorage.getItem('username');
    // In cookie mode, a GitHub session has no token; the cookie is checked by syncSession().
    const hasSession = Boolean(storedToken) || AUTH_SESSION_MODE === 'cookie';

    if (storedUsername && hasSession) {
      token.value = storedToken;
      username.value = storedUsername;
      name.value = localStorage.getItem('name');
      email.value = localStorage.getItem('email');
      avatarUrl.value = localStorage.getItem('avatar_url');
      loginMethod.value = localStorage.getItem('auth_method') as LoginMethod | null;
      isAuthenticated.value = true;
    } else {
      token.value = null;
      username.value = null;
      name.value = null;
      email.value = null;
      avatarUrl.value = null;
      loginMethod.value = null;
      isAuthenticated.value = false;
    }
  }

  async function checkSession() {
    // In bearer mode there is nothing to check without a token.
    if (AUTH_SESSION_MODE === 'bearer' && !token.value) {
      return;
    }

    try {
      const user = await getAuthService().getCurrentUser(token.value);

      if (!user) {
        // The session has expired or was signed out elsewhere.
        if (isAuthenticated.value) clearAuth();
        return;
      }

      if (!isAuthenticated.value) {
        // Cookie mode: the backend has just completed an OAuth sign-in and redirected here.
        setAuth(null, user.name);
        const provider = consumePendingOAuthProvider();
        if (provider) setLoginMethod(provider);
      } else if (user.name !== username.value) {
        username.value = user.name;
        localStorage.setItem('username', user.name);
      }
    } catch (error) {
      // Keep the stored state if the backend cannot be reached; it is checked again on reload.
      console.error('Failed to check the session.', error);
    }
  }

  /**
   * Checks the stored session against the backend's current user and updates the state: clears
   * it if the session has expired, or restores it from the session cookie in `cookie` mode.
   * Repeated calls share the same check unless `force` is set.
   */
  function syncSession(force = false): Promise<void> {
    if (!sessionCheck || force) {
      sessionCheck = checkSession();
    }
    return sessionCheck;
  }

  /** Resolves once the session check started by syncSession() has finished. */
  function whenSessionChecked(): Promise<void> {
    return sessionCheck ?? Promise.resolve();
  }

  return {
    token,
    username,
    name,
    email,
    avatarUrl,
    isAuthenticated,
    loginMethod,
    setAuth,
    setLoginMethod,
    clearAuth,
    initAuth,
    syncSession,
    whenSessionChecked,
  };
});
