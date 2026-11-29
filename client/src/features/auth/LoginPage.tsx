import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, LogIn, Sparkles } from 'lucide-react';
import {
  USER_ROLE_LABELS_AR,
  loginSchema,
  type DemoAccountDto,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { BrandLogoSlot } from '@/components/shared/BrandLogoSlot';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { getDefaultHomeRouteForRole } from '@/lib/navigation';
import { useAuth } from './useAuth';

export function LoginPage() {
  const navigate = useNavigate();
  const { login, demoLogin, sessionNoticeAr, clearSessionNotice } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeDemoEmail, setActiveDemoEmail] = useState<string | null>(null);

  const activeAlertAr = errorAr ?? sessionNoticeAr;

  const demoQuery = useQuery({
    queryKey: ['demo-accounts'],
    queryFn: async (): Promise<DemoAccountDto[]> => {
      const res = await apiRequest<{ accounts: DemoAccountDto[] }>(
        '/auth/demo-accounts',
        { skipAuthRefresh: true },
      );
      return res.data.accounts;
    },
    retry: false,
    staleTime: 60_000,
  });

  const demoAccounts = demoQuery.data ?? [];
  const showDemoSection = !demoQuery.isError && demoAccounts.length > 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAr(null);
    clearSessionNotice();

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorAr(
        parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات الدخول.',
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const loggedInUser = await login(parsed.data);
      navigate(getDefaultHomeRouteForRole(loggedInUser.role), {
        replace: true,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorAr(err.messageAr);
      } else {
        setErrorAr('تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDemoSignIn(accountEmail: string) {
    setErrorAr(null);
    setActiveDemoEmail(accountEmail);
    try {
      const loggedInUser = await demoLogin(accountEmail);
      navigate(getDefaultHomeRouteForRole(loggedInUser.role), {
        replace: true,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorAr(err.messageAr);
      } else {
        setErrorAr('تعذر تسجيل الدخول بالحساب التجريبي.');
      }
    } finally {
      setActiveDemoEmail(null);
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-canvas px-3 py-6 sm:px-4">
      <div className="w-full max-w-[460px] space-y-4">
        <Card className="overflow-hidden border-[#e2e8f0]">
          <div className="border-b-2 border-gold bg-navy px-5 py-6 text-center text-white">
            <div className="mb-3 flex justify-center">
              <BrandLogoSlot size="auth" />
            </div>
            <h1 className="text-xl font-bold text-white lg:text-2xl">
              منصة إدارة الجودة والاعتماد الأكاديمي
            </h1>
            <p className="mt-1 text-sm text-gold-light">
              جامعة المنصورة الأهلية — بوابة الدخول المؤسسية
            </p>
          </div>

          <CardHeader className="pb-2">
            <CardTitle className="text-center text-lg">تسجيل الدخول</CardTitle>
          </CardHeader>

          <CardContent>
            {activeAlertAr ? (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-3 text-sm font-medium text-[#7f1d1d]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{activeAlertAr}</span>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <Label htmlFor="login-email">
                  البريد الإلكتروني المؤسسي <span className="text-[#b91c1c]">*</span>
                </Label>
                <Input
                  id="login-email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  placeholder="name@mnu.edu.eg"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="text-start"
                  required
                />
              </div>

              <div>
                <Label htmlFor="login-password">
                  كلمة المرور <span className="text-[#b91c1c]">*</span>
                </Label>
                <Input
                  id="login-password"
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="text-start"
                  required
                />
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={isSubmitting || activeDemoEmail !== null}
              >
                <LogIn className="h-4 w-4 rtl-mirror" aria-hidden="true" />
                <span>{isSubmitting ? 'جاري التحقق...' : 'دخول إلى المنصة'}</span>
              </Button>
            </form>
          </CardContent>
        </Card>

        {showDemoSection ? (
          <Card className="border-[#e6c65c] bg-white">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-navy-dark">
                <Sparkles className="h-4 w-4 text-gold" aria-hidden="true" />
                <CardTitle className="text-base">
                  الدخول السريع للعرض التجريبي
                </CardTitle>
              </div>
              <p className="text-xs text-[#475569]">
                اختر أي دور مؤسسي للدخول المباشر واستعراض صلاحيات المنصة.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {demoAccounts.map((account) => {
                const isBusy = activeDemoEmail === account.email;
                return (
                  <button
                    key={account.email}
                    type="button"
                    disabled={isSubmitting || activeDemoEmail !== null}
                    onClick={() => void handleDemoSignIn(account.email)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 overflow-hidden rounded-[10px] border border-[#cbd5e1] bg-surface-muted px-3 py-2.5 text-start transition-colors hover:border-gold hover:bg-gold-tint disabled:opacity-55"
                  >
                    <span className="block min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-navy-dark">
                        {account.fullNameAr}
                      </span>
                      <span className="block truncate text-xs text-[#475569]">
                        {account.jobTitleAr || USER_ROLE_LABELS_AR[account.role]}
                        {account.facultyNameAr
                          ? ` — ${account.facultyNameAr}`
                          : ''}
                      </span>
                    </span>
                    <span className="flex max-w-[46%] shrink-0 flex-col items-end overflow-hidden text-end">
                      <span className="inline-block rounded-full bg-navy px-2.5 py-1 text-[0.75rem] font-semibold text-gold-light">
                        {isBusy ? 'جاري الدخول...' : 'دخول'}
                      </span>
                      <span className="mt-0.5 block max-w-full text-[0.6875rem] text-[#64748b]">
                        <BidiText truncate>{account.email}</BidiText>
                      </span>
                    </span>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
