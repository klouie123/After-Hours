import type { ReactNode } from 'react';

export function GameViewportShell({
  header,
  errorBanner,
  mobileNarratorSlot,
  mobileRosterSlot,
  mobileStageActionSlot,
  mobileNoticeOverlaySlot,
  mobileFullScreenSlot,
  mobileFullRosterSlot,
  mobileSkillDeckSlot,
  mobileConfirmDockSlot,
  mobileFocus,
  hasFullScreenContent,
  desktopMainSlot,
  desktopSidebarSlot,
  bottomDock,
  overlays,
  transparentCanvas = false,
}: {
  header: ReactNode;
  errorBanner?: ReactNode;
  mobileNarratorSlot: ReactNode;
  mobileRosterSlot?: ReactNode;
  mobileStageActionSlot?: ReactNode;
  mobileNoticeOverlaySlot?: ReactNode;
  mobileFullScreenSlot?: ReactNode;
  mobileFullRosterSlot: ReactNode;
  mobileSkillDeckSlot?: ReactNode;
  mobileConfirmDockSlot?: ReactNode;
  mobileFocus: 'story' | 'players';
  hasFullScreenContent: boolean;
  desktopMainSlot: ReactNode;
  desktopSidebarSlot: ReactNode;
  bottomDock: ReactNode;
  overlays?: ReactNode;
  transparentCanvas?: boolean;
}) {
  return (
    <div
      className={`h-[100dvh] md:h-auto md:min-h-[100dvh] overflow-hidden md:overflow-visible ${
        transparentCanvas ? 'relative z-10 bg-transparent' : 'bg-[#17191F]'
      } text-[#E8D9B7] flex flex-col`}
    >
      {header}

      {/* MOBILE (< md): Fixed viewport-filling portrait-first game workspace */}
      <main className="md:hidden flex-1 min-h-0 flex flex-col overflow-hidden px-safe pt-2 pb-1.5 gap-2">
        {errorBanner && <div className="shrink-0">{errorBanner}</div>}

        {hasFullScreenContent && mobileFullScreenSlot ? (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-0.5">
            {mobileFullScreenSlot}
          </div>
        ) : mobileFocus === 'players' ? (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-0.5">
            {mobileFullRosterSlot}
          </div>
        ) : (
          <div className="relative flex-1 min-h-0 flex flex-col gap-2 overflow-hidden mp-landscape-shell-grid">
            {/* Primary storytelling stage (fixed height narrator + reserved captions) */}
            <div className="shrink-0 mp-landscape-col">
              {mobileNarratorSlot}
            </div>

            {/* Interactive gameplay column: collectible skill deck centerpiece + confirm dock (or roster if supplied) */}
            <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden mp-landscape-col">
              {mobileRosterSlot && (
                <div className={mobileStageActionSlot ? 'shrink-0' : 'flex-1 min-h-0 flex flex-col overflow-hidden'}>
                  {mobileRosterSlot}
                </div>
              )}

              {mobileStageActionSlot && (
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-0.5 space-y-2">
                  {mobileStageActionSlot}
                </div>
              )}

              {mobileSkillDeckSlot && (
                <div
                  className={
                    mobileRosterSlot
                      ? 'shrink-0'
                      : 'flex-1 min-h-0 flex flex-col justify-center overflow-hidden'
                  }
                >
                  {mobileSkillDeckSlot}
                </div>
              )}

              {mobileConfirmDockSlot && <div className="shrink-0">{mobileConfirmDockSlot}</div>}
            </div>

            {/* Non-layout-shifting informational notice pill overlay layer */}
            {mobileNoticeOverlaySlot}
          </div>
        )}
      </main>

      {/* DESKTOP (md+): Preserved balanced 12-column workspace with sticky sidebar */}
      <main className="hidden md:block flex-1 max-w-7xl w-full mx-auto px-6 lg:px-8 py-6 space-y-4">
        {errorBanner}
        <div className="grid grid-cols-12 gap-5 lg:gap-7 items-start">
          <div className="col-span-7 xl:col-span-8 min-w-0">
            {desktopMainSlot}
          </div>
          <aside className="col-span-5 xl:col-span-4 sticky top-[4.75rem] space-y-4 min-w-0">
            {desktopSidebarSlot}
          </aside>
        </div>
      </main>

      {bottomDock}
      {overlays}
    </div>
  );
}
