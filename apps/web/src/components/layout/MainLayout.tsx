import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { TeacherSidebar } from '@/components/teacher/Sidebar';
import { TokenBalanceBanner } from '@/components/billing/TokenBalanceBanner';
import { ThemeToggle } from '@/context/ColorTheme';
import '@/styles/teacher-dashboard.css';
import { CYBER_FONT_STYLE } from '@/lib/theme';

export function MainLayout({
  children,
  fillViewport = false,
}: {
  children: ReactNode;
  fillViewport?: boolean;
}) {
  const { pathname } = useLocation();
  return (
    <div
      className={[
        'td-dash relative flex min-h-screen w-full max-w-full bg-transparent text-slate-100',
        fillViewport ? 'h-screen overflow-hidden' : 'min-h-dvh',
      ].join(' ')}
      style={CYBER_FONT_STYLE}
    >
      <TeacherSidebar />
      <div
        className={[
          'relative z-10 min-w-0 flex-1 overflow-y-auto pt-16 md:pt-16',
          fillViewport ? 'flex min-h-0 flex-col overflow-hidden' : '',
        ].join(' ')}
      >
        {pathname === '/' ? (
          <div className="pointer-events-none absolute right-4 top-4 z-[90]">
            <div className="pointer-events-auto">
              <ThemeToggle />
            </div>
          </div>
        ) : null}
        <TokenBalanceBanner />
        {children}
      </div>
    </div>
  );
}

export default MainLayout;
