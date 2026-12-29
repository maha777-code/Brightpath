import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, ChevronRight, CreditCard, LogOut, Moon, Settings, Sparkles, SunMedium } from 'lucide-react';
import { useColorTheme, type ColorTheme } from '@/context/ColorTheme';
import { useAuth } from '@/context/AuthContext';
import { useDisplayUser } from '@/lib/displayUser';
import { api } from '@/lib/api';
import { PRICING_PLANS } from '@/pages/pricingData';

const THEMES: { id: ColorTheme; label: string; icon: typeof SunMedium }[] = [
  { id: 'light', label: 'Light', icon: SunMedium },
  { id: 'dark', label: 'Dark', icon: Moon },
];

const TRIAL_PLANS = new Set(['free', 'teacher_free', 'student_free', 'parent_free']);

const PLAN_CATALOG: Record<string, string> = {
  free: 'teacher-pro',
  teacher_free: 'teacher-pro',
  teacher_pro: 'teacher-pro',
  student_free: 'student-pro',
  student_pro: 'student-pro',
  parent_free: 'parent-pro',
  family_plan: 'parent-pro',
  tutor_center_pro: 'tutor-center',
  center_pro: 'tutor-center',
  school_enterprise: 'school',
};

const ROLE_LABEL: Record<string, string> = {
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
  org_admin: 'School admin',
  center_admin: 'Center admin',
};

const ADMIN_SETTINGS: Record<string, { label: string; path: string }> = {
  org_admin: { label: 'School settings', path: '/admin/school-dashboard/settings' },
  center_admin: { label: 'Center settings', path: '/admin/center-dashboard/settings' },
};

function isTrialPlan(plan: string | null | undefined) {
  return !plan || TRIAL_PLANS.has(plan);
}

function planTitle(planType: string | null | undefined) {
  const catalogId = PLAN_CATALOG[planType ?? ''] ?? '';
  return PRICING_PLANS.find((item) => item.id === catalogId)?.title ?? 'Current plan';
}

function intervalCopy(interval: string | null | undefined) {
  if (interval === 'yearly' || interval === 'annual') return 'Billed yearly';
  if (interval === 'monthly') return 'Billed monthly';
  return null;
}

function resetCopy(iso: string | null | undefined) {
  if (!iso) return 'Renewal date appears after the first successful payment.';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Renewal date appears after the first successful payment.';
  const days = Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86_400_000));
  const formatted = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `Renews on ${formatted} (${days} day${days === 1 ? '' : 's'})`;
}

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MV';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return (first + last).toUpperCase();
}

function MenuRow({
  icon,
  tone,
  label,
  detail,
  onClick,
}: {
  icon: ReactNode;
  tone: 'blue' | 'violet' | 'pink' | 'amber';
  label: string;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" className="mv-acct-row" onClick={onClick}>
      <span className="mv-acct-tile" data-tone={tone}>
        {icon}
      </span>
      <span className="mv-acct-row-text">
        <span className="mv-acct-row-label">{label}</span>
        {detail ? <span className="mv-acct-row-detail">{detail}</span> : null}
      </span>
      <ChevronRight className="mv-acct-chevron h-4 w-4 shrink-0" aria-hidden="true" />
    </button>
  );
}

export function ProfileSettingsMenu({ expand = 'up' }: { expand?: 'up' | 'down' }) {
  const navigate = useNavigate();
  const { theme, setTheme } = useColorTheme();
  const { user, teacher, parent, organization, role, planType, logout } = useAuth();
  const { userName, schoolName } = useDisplayUser();
  const [open, setOpen] = useState(false);
  const [billing, setBilling] = useState<{ interval: string | null; nextBillingDate: string | null; planType: string | null } | null>(null);
  const [tokens, setTokens] = useState<{ balance: number; grantAmount: number; grantKind: 'trial' | 'monthly'; warn: boolean; exhausted: boolean; dailyCap: number | null; dailyUsed: number } | null>(null);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const activePlan = billing?.planType ?? organization?.planType ?? planType ?? user?.planType ?? null;
  const basic = isTrialPlan(activePlan);

  useEffect(() => {
    if (!role) return;
    let cancelled = false;
    api
      .paymentStatus()
      .then((res) => {
        if (cancelled) return;
        setBilling({
          interval: res.billingInterval ?? null,
          nextBillingDate: res.nextBillingDate ?? null,
          planType: res.planType ?? null,
        });
      })
      .catch(() => undefined);
    api
      .tokenBalance()
      .then((res) => {
        if (!cancelled) setTokens(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [role]);

  const placePanel = useCallback(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!root || !panel) return;

    const anchor = root.getBoundingClientRect();
    const margin = 12;
    const gap = 8;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(panel.offsetWidth || 384, viewportWidth - margin * 2);
    let left = anchor.left;
    if (left + width > viewportWidth - margin) left = viewportWidth - margin - width;
    left = Math.max(margin, left);

    if (expand === 'up') {
      const maxHeight = Math.max(180, anchor.top - gap - margin);
      setPanelStyle({
        position: 'fixed',
        left,
        width,
        top: 'auto',
        bottom: viewportHeight - anchor.top + gap,
        maxHeight,
        zIndex: 80,
      });
      return;
    }

    const maxHeight = Math.max(180, viewportHeight - anchor.bottom - gap - margin);
    setPanelStyle({
      position: 'fixed',
      left,
      width,
      top: anchor.bottom + gap,
      bottom: 'auto',
      maxHeight,
      zIndex: 80,
    });
  }, [expand]);

  useLayoutEffect(() => {
    if (!open) return;
    placePanel();
    const onReposition = () => placePanel();
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open, placePanel, billing, userName, schoolName]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const goPricing = () => navigate('/pricing');
  const title = (organization?.maxLicenses ?? 0) >= 100_000 ? 'District' : planTitle(activePlan);
  const interval = intervalCopy(billing?.interval);
  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';
  const email = user?.email || teacher?.email || parent?.email || '';
  const subject = teacher?.subjectFocus?.trim();
  const school = organization?.name || schoolName;
  const adminSettings = ADMIN_SETTINGS[role ?? ''];

  const manage = async () => {
    try {
      const { url } = await api.openDodoPortal();
      window.location.assign(url);
    } catch {
      goPricing();
    }
  };

  return (
    <div ref={rootRef} className="mv-settings" data-expand={expand}>
      {basic ? (
        <button type="button" className="mv-sb-upgrade" title="Subscribe" onClick={goPricing}>
          <Sparkles className="mv-sb-icon" aria-hidden="true" />
          <span className="mv-sb-label">
            <span className="mv-sb-label-main">Subscribe</span>
          </span>
        </button>
      ) : null}
      <button
        type="button"
        className="mv-sb-link"
        data-active={open ? 'true' : undefined}
        title="Settings"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <Settings className="mv-sb-icon" aria-hidden="true" />
        <span className="mv-sb-label">
          <span className="mv-sb-label-main">Settings</span>
        </span>
      </button>

      {open
        ? createPortal(
            <div
              ref={panelRef}
              id={menuId}
              className="mv-acct"
              role="menu"
              aria-label="Account and settings"
              style={panelStyle}
            >
              <div className="mv-acct-head">
                <span className="mv-acct-avatar" aria-hidden="true">
                  {initials(userName)}
                </span>
                <div className="mv-acct-id">
                  <p className="mv-acct-name">{userName}</p>
                  {email ? <p className="mv-acct-email">{email}</p> : null}
                </div>
                <span className="mv-acct-badge" data-pro={basic ? undefined : ''}>
                  {basic ? null : <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  {title}
                </span>
              </div>

              <dl className="mv-acct-facts">
                <div>
                  <dt>Role</dt>
                  <dd>{ROLE_LABEL[role ?? ''] ?? role ?? '—'}</dd>
                </div>
                {school ? (
                  <div>
                    <dt>School</dt>
                    <dd>{school}</dd>
                  </div>
                ) : null}
                {subject ? (
                  <div>
                    <dt>Subject</dt>
                    <dd>{subject}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Member since</dt>
                  <dd>{memberSince}</dd>
                </div>
              </dl>

              <div className="mv-acct-plan">
                <p className="mv-acct-plan-kicker">Plan &amp; billing</p>
                <p className="mv-acct-plan-title">
                  {title}
                  {interval ? <span>{interval}</span> : null}
                </p>
            <p className="mv-acct-plan-meta">
              {basic ? '7-day trial. Subscribe to continue after the trial.' : resetCopy(billing?.nextBillingDate)}
            </p>
            {tokens ? (
              <p className="mv-acct-plan-meta">
                {tokens.balance.toLocaleString('en-US')} of {tokens.grantAmount.toLocaleString('en-US')} tokens left
                {tokens.grantKind === 'trial' ? ' in this trial' : ' this month'}.
                {tokens.dailyCap != null ? ` ${tokens.dailyUsed} of ${tokens.dailyCap} used today.` : ''}
                {tokens.warn ? ' 20% or less remaining.' : ''}
                {tokens.exhausted ? ' AI jobs are paused until you choose a plan.' : ''}
              </p>
            ) : null}
                <button type="button" className="mv-acct-plan-link" onClick={basic ? goPricing : () => void manage()}>
                  {basic ? 'Subscribe' : 'Manage subscription'}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <p className="mv-acct-label">Account</p>
              <div className="mv-acct-list">
                {basic ? null : (
                  <MenuRow
                    icon={<CreditCard className="h-4 w-4" />}
                    tone="violet"
                    label="Billing & invoices"
                    detail="Payment method and receipts"
                    onClick={() => void manage()}
                  />
                )}
                <MenuRow
                  icon={<Sparkles className="h-4 w-4" />}
                  tone="blue"
                  label="Plans & pricing"
                  detail="Compare every plan"
                  onClick={goPricing}
                />
                {adminSettings ? (
                  <MenuRow
                    icon={<Building2 className="h-4 w-4" />}
                    tone="amber"
                    label={adminSettings.label}
                    onClick={() => navigate(adminSettings.path)}
                  />
                ) : null}
              </div>

              <p className="mv-acct-label">Appearance</p>
              <div className="mv-acct-seg" role="radiogroup" aria-label="Theme">
                {THEMES.map((option) => {
                  const selected = theme === option.id;
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className="mv-acct-seg-btn"
                      onClick={() => setTheme(option.id)}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {option.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                role="menuitem"
                className="mv-acct-logout"
                onClick={() => {
                  setOpen(false);
                  logout();
                  navigate('/login');
                }}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Log out
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
