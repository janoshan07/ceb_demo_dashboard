import React, { useState, useEffect, useId, useMemo } from 'react';

/**
 * Modern segmented SVG doughnut chart with smooth mount draw animation,
 * crisp slice gaps, subtle gradients, active focus dimming, and interactive
 * progress-bar legend tiles.
 */
const SVGDonutChart = ({
  data = [],
  nameKey = 'name',
  valueKey = 'value',
  colors = ['#2563EB', '#10B981', '#6366F1', '#F59E0B', '#EC4899', '#06B6D4'],
  centerLabel = 'Total'
}) => {
  const [activeIndex, setActiveIndex] = useState(null);
  const [mounted, setMounted] = useState(false);
  const gradientPrefix = useId().replace(/:/g, '');

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const chartData = useMemo(() => {
    const clean = (data || []).map((item, idx) => ({
      ...item,
      label: item?.[nameKey] ?? `Segment ${idx + 1}`,
      val: Math.max(Number(item?.[valueKey]) || 0, 0),
      color: item?.color || colors[idx % colors.length],
    }));

    const total = clean.reduce((sum, item) => sum + item.val, 0);
    const nonZeroCount = clean.filter((item) => item.val > 0).length;

    const radius = 58;
    const strokeWidth = 15;
    const circumference = 2 * Math.PI * radius; // ~364.42
    const gapSize = nonZeroCount > 1 ? 5.5 : 0;

    const segments = clean.reduce(
      (acc, item, index) => {
        const percent = total > 0 ? (item.val / total) * 100 : 0;
        const rawLength = (percent / 100) * circumference;
        const drawLength = item.val > 0
          ? Math.max(rawLength - gapSize, nonZeroCount > 1 ? 3 : rawLength)
          : 0;
        const dashOffset = -(acc.offset + (nonZeroCount > 1 ? gapSize / 2 : 0));

        acc.list.push({
          ...item,
          index,
          percent,
          drawLength,
          dashOffset,
          gradId: `${gradientPrefix}-seg-${index}`,
        });
        acc.offset += rawLength;
        return acc;
      },
      { offset: 0, list: [] }
    ).list;

    return {
      total,
      nonZeroCount,
      radius,
      strokeWidth,
      circumference,
      segments,
    };
  }, [data, nameKey, valueKey, colors, gradientPrefix]);

  if (!data || data.length === 0) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '220px', color: '#94A3B8', fontSize: '0.85rem' }}>
        No segment data available.
      </div>
    );
  }

  const { total, radius, strokeWidth, circumference, segments } = chartData;
  const activeSeg = activeIndex !== null ? segments[activeIndex] : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem', width: '100%' }}>
      {/* Centered Modern Doughnut Ring + Inner Hub */}
      <div style={{ position: 'relative', width: '196px', height: '196px', margin: '0 auto' }}>
        <svg viewBox="0 0 150 150" width="100%" height="100%" style={{ transform: 'rotate(-90deg)', overflow: 'visible' }}>
          <defs>
            {segments.map((seg) => (
              <linearGradient key={seg.gradId} id={seg.gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={seg.color} stopOpacity="1" />
                <stop offset="100%" stopColor={seg.color} stopOpacity="0.78" />
              </linearGradient>
            ))}
            <filter id={`${gradientPrefix}-glow`} x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#0F172A" floodOpacity="0.14" />
            </filter>
          </defs>

          {/* Subtle outer hairline & backing track */}
          <circle
            cx="75"
            cy="75"
            r={radius + strokeWidth / 2 + 4}
            fill="none"
            stroke="#F1F5F9"
            strokeWidth="1"
          />
          <circle
            cx="75"
            cy="75"
            r={radius}
            fill="transparent"
            stroke="#F1F5F9"
            strokeWidth={strokeWidth}
          />

          {/* Donut Segments */}
          {segments.map((seg, i) => {
            if (seg.val <= 0) return null;
            const isActive = activeIndex === i;
            const isDimmed = activeIndex !== null && !isActive;

            return (
              <circle
                key={seg.gradId}
                cx="75"
                cy="75"
                r={radius}
                fill="transparent"
                stroke={`url(#${seg.gradId})`}
                strokeWidth={isActive ? strokeWidth + 3.5 : strokeWidth}
                strokeDasharray={`${mounted ? seg.drawLength : 0} ${circumference}`}
                strokeDashoffset={seg.dashOffset}
                strokeLinecap={chartData.nonZeroCount === 1 ? 'butt' : 'round'}
                filter={isActive ? `url(#${gradientPrefix}-glow)` : undefined}
                style={{
                  cursor: 'pointer',
                  opacity: isDimmed ? 0.35 : 1,
                  transformOrigin: '75px 75px',
                  transform: isActive ? 'scale(1.02)' : 'scale(1)',
                  transition: 'stroke-dasharray 0.65s cubic-bezier(0.16, 1, 0.3, 1), stroke-width 0.18s ease, opacity 0.18s ease, transform 0.18s ease',
                }}
                onMouseEnter={() => setActiveIndex(i)}
                onMouseLeave={() => setActiveIndex(null)}
              />
            );
          })}
        </svg>

        {/* Center Metric Hub */}
        <div
          style={{
            position: 'absolute',
            inset: '28px',
            borderRadius: '50%',
            background: '#FFFFFF',
            border: '1px solid #F1F5F9',
            boxShadow: 'inset 0 1px 3px rgba(15, 23, 42, 0.03)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            textAlign: 'center',
            padding: '0.5rem',
            pointerEvents: 'none',
          }}
        >
          {activeSeg ? (
            <>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', maxWidth: '100%' }}>
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: activeSeg.color, flexShrink: 0 }} />
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeSeg.label}
                </span>
              </div>
              <span style={{ fontSize: '1.35rem', fontWeight: 800, color: activeSeg.color, lineHeight: 1.15, marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em' }}>
                {activeSeg.percent.toFixed(1)}%
              </span>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748B', marginTop: '0.1rem', fontVariantNumeric: 'tabular-nums' }}>
                {activeSeg.val.toLocaleString()}
              </span>
            </>
          ) : (
            <>
              <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                {centerLabel}
              </span>
              <span style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0F172A', lineHeight: 1.15, marginTop: '0.12rem', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em' }}>
                {total.toLocaleString()}
              </span>
              <span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#94A3B8', marginTop: '0.1rem' }}>
                {segments.length} {segments.length === 1 ? 'Category' : 'Categories'}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Interactive Progress-Bar Legend Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.5rem', width: '100%' }}>
        {segments.map((seg, i) => {
          const isActive = activeIndex === i;
          return (
            <div
              key={seg.gradId}
              onMouseEnter={() => setActiveIndex(i)}
              onMouseLeave={() => setActiveIndex(null)}
              style={{
                padding: '0.55rem 0.7rem',
                borderRadius: '12px',
                border: `1px solid ${isActive ? seg.color : '#E2E8F0'}`,
                backgroundColor: isActive ? '#FFFFFF' : '#F8FAFC',
                boxShadow: isActive ? '0 4px 12px rgba(15, 23, 42, 0.06)' : 'none',
                cursor: 'pointer',
                transition: 'border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: seg.color, flexShrink: 0 }} />
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {seg.label}
                  </span>
                </div>
                <span style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  color: seg.color,
                  backgroundColor: `${seg.color}16`,
                  padding: '0.08rem 0.42rem',
                  borderRadius: '999px',
                  fontVariantNumeric: 'tabular-nums',
                  flexShrink: 0,
                }}>
                  {seg.percent.toFixed(1)}%
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginTop: '0.4rem' }}>
                <div style={{ flex: 1, height: '4px', borderRadius: '999px', backgroundColor: '#E2E8F0', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${mounted ? Math.min(seg.percent, 100) : 0}%`,
                      height: '100%',
                      borderRadius: '999px',
                      backgroundColor: seg.color,
                      transition: 'width 0.65s cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  />
                </div>
                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
                  {seg.val.toLocaleString()}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default React.memo(SVGDonutChart);
