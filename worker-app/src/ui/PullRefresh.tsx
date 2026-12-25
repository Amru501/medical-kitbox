import { useRef, useState, type ReactNode, type TouchEvent } from "react";
import { useTranslation } from "react-i18next";

export function PullRefresh({
  onRefresh,
  children,
}: {
  onRefresh: () => Promise<void>;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const startY = useRef(0);
  const [offset, setOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  function onTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (refreshing) {
      return;
    }
    const scrollTop = event.currentTarget.scrollTop;
    if (scrollTop <= 0) {
      startY.current = event.touches[0].clientY;
    } else {
      startY.current = 0;
    }
  }

  function onTouchMove(event: TouchEvent<HTMLDivElement>) {
    if (refreshing || startY.current === 0) {
      return;
    }
    const delta = event.touches[0].clientY - startY.current;
    setOffset(Math.max(0, Math.min(delta, 120)));
  }

  async function onTouchEnd() {
    if (refreshing) {
      return;
    }
    const shouldRefresh = offset > 64;
    setOffset(0);
    startY.current = 0;
    if (!shouldRefresh) {
      return;
    }
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={() => {
        void onTouchEnd();
      }}
    >
      {refreshing || offset > 0 ? (
        <p role="status" className="text-center text-base text-slate-600" style={{ height: offset || 48 }}>
          {refreshing || offset > 64 ? t("refreshing") : t("pullToRefresh")}
        </p>
      ) : null}
      {children}
    </div>
  );
}
