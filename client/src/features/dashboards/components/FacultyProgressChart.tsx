import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import type { ComparisonBarItem } from './RtlCharts';

function barColor(rate: number): string {
  if (rate >= 50) return '#16a34a';
  if (rate >= 35) return '#c9a227';
  return '#ea580c';
}

/**
 * Direction D: a real chart that explains itself — one horizontal bar per
 * faculty, the faculty's FULL name written beside its bar, and the exact
 * percentage printed at the end of the bar. No truncated axis labels.
 */
export function FacultyProgressChart({
  items,
  titleAr = 'نسبة إنجاز كل كلية',
  captionAr = 'كل سطر = كلية، وطول الشريط اللي قدام اسمها = نسبة ملفاتها اللي خلصت واتعتمدت نهائياً، والرقم اللي في آخر الشريط هو النسبة بالظبط.',
}: {
  items: readonly ComparisonBarItem[];
  titleAr?: string;
  captionAr?: string;
}) {
  const sorted = [...items].sort((a, b) => b.completionRate - a.completionRate);
  return (
    <div className="qms-card p-4 lg:p-5" dir="rtl">
      <h3 className="text-base font-extrabold text-navy-dark">{titleAr}</h3>
      <p className="mt-1 text-xs leading-relaxed text-[#64748b]">
        {captionAr}
      </p>
      <div
        className="mt-3"
        dir="ltr"
        style={{ height: Math.max(180, sorted.length * 38 + 24) }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={sorted}
            layout="vertical"
            margin={{ top: 0, right: 0, bottom: 0, left: 8 }}
            barCategoryGap="22%"
          >
            <XAxis type="number" domain={[0, 100]} hide />
            <YAxis
              type="category"
              dataKey="nameAr"
              width={168}
              tick={{ fontSize: 11.5, fill: '#334155', fontWeight: 600 }}
              axisLine={false}
              tickLine={false}
            />
            <Bar
              isAnimationActive={false}
              dataKey="completionRate"
              radius={[0, 6, 6, 0]}
              barSize={16}
              background={{ fill: '#eef2f7', radius: 6 }}
            >
              {sorted.map((item) => (
                <Cell key={item.nameAr} fill={barColor(item.completionRate)} />
              ))}
              <LabelList
                dataKey="completionRate"
                position="right"
                formatter={(value) => `${value ?? 0}٪`}
                style={{ fontSize: 12, fontWeight: 800, fill: '#122f4a' }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
