"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ADMIN_BUSINESS_MONTHLY_CHART_TIMEOUT_MESSAGE,
  ADMIN_PARENT_DASHBOARD_VIEWS_EMPTY_MESSAGE,
  type AdminTrendPoint,
} from "@/lib/admin-business-monthly";

export type BusinessKpiChartRow = AdminTrendPoint & { label: string };

function monthTooltipLabel(
  _: unknown,
  payload: ReadonlyArray<{ payload?: { label?: string } }>
): string {
  const p0 = payload[0];
  return p0?.payload?.label ?? "";
}

export function BusinessKpiTrendCharts(props: {
  rows: BusinessKpiChartRow[];
  chartsUnavailable: boolean;
  parentViewsEmpty: boolean;
  onRetryMonthly: () => void;
  monthlyRetrying: boolean;
}) {
  const { rows, chartsUnavailable, parentViewsEmpty, onRetryMonthly, monthlyRetrying } =
    props;

  if (chartsUnavailable) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
        <p className="text-sm text-amber-900 font-medium">
          {ADMIN_BUSINESS_MONTHLY_CHART_TIMEOUT_MESSAGE}
        </p>
        <button
          type="button"
          onClick={onRetryMonthly}
          disabled={monthlyRetrying}
          className="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 disabled:opacity-50"
        >
          {monthlyRetrying ? "重試中…" : "重試"}
        </button>
      </div>
    );
  }

  if (rows.length === 0) {
    return <p className="text-sm text-gray-500">暫無趨勢數據</p>;
  }

  return (
    <>
      <h3 className="text-sm font-bold text-gray-800">
        付費 / 免費用戶新增趨勢 — 最近 12 個曆月
      </h3>
      <div className="h-64 w-full" style={{ minWidth: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} />
            <Tooltip labelFormatter={monthTooltipLabel} />
            <Legend />
            <Line
              type="monotone"
              dataKey="free_tier_new_users"
              name="免費用戶新增"
              stroke="#14b8a6"
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="paid_tier_new_users"
              name="月費用戶新增"
              stroke="#8b5cf6"
              dot={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <h3 className="text-sm font-bold text-gray-800">
        曾完成練習學生（人）— 最近 12 個曆月
      </h3>
      <div className="h-64 w-full" style={{ minWidth: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} />
            <Tooltip labelFormatter={monthTooltipLabel} />
            <Line
              type="monotone"
              dataKey="practice_students"
              name="人數"
              stroke="#059669"
              dot={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <h3 className="text-sm font-bold text-gray-800">
        家長儀表板瀏覽（次）— 最近 12 個曆月
      </h3>
      {parentViewsEmpty ? (
        <div className="h-32 w-full flex items-center justify-center rounded-xl border border-gray-100 bg-gray-50 text-sm text-gray-500">
          {ADMIN_PARENT_DASHBOARD_VIEWS_EMPTY_MESSAGE}
        </div>
      ) : (
        <div className="h-64 w-full" style={{ minWidth: 280 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
              <YAxis allowDecimals={false} />
              <Tooltip labelFormatter={monthTooltipLabel} />
              <Line
                type="monotone"
                dataKey="parent_views"
                name="次數"
                stroke="#d97706"
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <h3 className="text-sm font-bold text-gray-800">學生註冊（依性別 • 曆月）</h3>
      <div className="h-72 w-full" style={{ minWidth: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} />
            <Tooltip labelFormatter={monthTooltipLabel} />
            <Legend />
            <Bar dataKey="male" name="男" stackId="a" fill="#3b82f6" />
            <Bar dataKey="female" name="女" stackId="a" fill="#ec4899" />
            <Bar dataKey="undisclosed" name="未填" stackId="a" fill="#94a3b8" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}