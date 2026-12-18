import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import { User, LoginPayload, LoginChallenge } from '@/types/auth';

async function fetchMeWithProfileDetails(setPermissions: (p: string[]) => void): Promise<User> {
  const res = await api.get<{ user: User; permissions: string[] }>('/auth/me');
  const authUser = res.data.user;
  const needsPermissions = authUser.role !== 'SUPER_ADMIN' && authUser.role !== 'TENANT_ADMIN';
  if (needsPermissions) {
    setPermissions(res.data.permissions ?? []);

    await Promise.all([
      api
        .get<{ lastName?: string }>('/hr/employees/me')
        .then((r) => {
          if (r.data.lastName) authUser.lastName = r.data.lastName;
        })
        .catch(() => {}),
    ]);
  }
  return authUser;
}

export function useMe() {
  const { setUser, setPermissions } = useAuthStore();

  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const user = await fetchMeWithProfileDetails(setPermissions);
      setUser(user);
      return user;
    },
    retry: false,
    staleTime: 1000 * 60 * 5,
  });
}

/** What happens once the server has set the session cookies. */
function useStartSession() {
  const { setUser, setPermissions } = useAuthStore();
  const queryClient = useQueryClient();

  return async () => {
    sessionStorage.removeItem('mood_selector_shown');
    const user = await fetchMeWithProfileDetails(setPermissions);
    setUser(user);
    queryClient.invalidateQueries({ queryKey: ['me'] });
  };
}

export function useLogin() {
  const startSession = useStartSession();

  return useMutation({
    mutationFn: async (payload: LoginPayload) => {
      const res = await api.post<LoginChallenge | { user: User }>('/auth/login', payload);
      return res.data;
    },
    onSuccess: async (data) => {
      // With a code still to enter, there is no session yet.
      if ('requiresMfa' in data) return;
      await startSession();
    },
  });
}

export function useVerifyLoginCode() {
  const startSession = useStartSession();

  return useMutation({
    mutationFn: async (payload: { challengeToken: string; code: string }) => {
      await api.post('/auth/login/verify-otp', payload);
    },
    onSuccess: startSession,
  });
}

export function useResendLoginCode() {
  return useMutation({
    mutationFn: async (payload: { challengeToken: string }) => {
      await api.post('/auth/login/resend-otp', payload);
    },
  });
}

export function useSuperAdminLogin() {
  const { setUser } = useAuthStore();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: { email: string; password: string }) => {
      const res = await api.post<{ user: User }>('/auth/admin/login', payload);
      return res.data;
    },
    onSuccess: (data) => {
      setUser(data.user);
      queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function useLogout() {
  const { logout } = useAuthStore();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      await api.post('/auth/logout');
    },
    onSuccess: () => {
      sessionStorage.removeItem('mood_selector_shown');
      logout();
      queryClient.clear();
    },
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: async (payload: { email: string; tenantSlug: string }) => {
      const res = await api.post('/auth/forgot-password', payload);
      return res.data;
    },
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: async (payload: {
      token?: string;
      otpCode?: string;
      newPassword: string;
      email?: string;
      tenantSlug?: string;
    }) => {
      const res = await api.post('/auth/reset-password', payload);
      return res.data;
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: async (payload: { currentPassword: string; newPassword: string }) => {
      const res = await api.post('/auth/change-password', payload);
      return res.data;
    },
  });
}

export function useAcceptInvite() {
  return useMutation({
    mutationFn: async (payload: { inviteToken: string; password: string }) => {
      const res = await api.post('/auth/users/accept-invite', payload);
      return res.data;
    },
  });
}

export function useVerifyOtp() {
  return useMutation({
    mutationFn: (dto: { otp: string; tenantSlug?: string }) =>
      api.post('/auth/verify-otp', dto).then((r) => r.data),
  });
}

export function useResendOtp() {
  return useMutation({
    mutationFn: (dto: { tenantSlug?: string }) =>
      api.post('/auth/resend-otp', dto).then((r) => r.data),
  });
}
