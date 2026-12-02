import React, { useState, useEffect, useMemo } from 'react';
import { formatCompactAxis } from './SVGLineChart';

const buildRoundedTopBarPath = (x, y, width, height, radius = 8) => {
  if (height <= 0 || width <= 0) return '';
  const r = Math.min(radius, width / 2, height);
  const bottom = y + height;
  return [
    `M ${x} ${bottom}`,
    `L ${x} ${y + r}`,
    `Q ${x} ${y} ${x + r} ${y}`,
    `L ${x + width - r} ${y}`,
    `Q ${x + width} ${y} ${x + width} ${y + r}`,
    `L ${x + width} ${bottom}`,
    'Z'
  ].join(' ');
};

const SVGColumnChart = ({
  data = [],
  labelKey = 'label',
  valueKey = 'value',
  subLabelKey = 'subLabel',
  colorKey = 'color',
  defaultColor = '#007AFF',
  axisFormatter = formatCompactAxis,
  valueFormatter = (val) => Number(val || 0).toLocaleString(),
  emptyMessage = 'No operational metrics available.',
}) => {
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const geometry = useMemo(() => {
    if (!data || data.length === 0) return null;

    const svgWidth = 640;
    const svgHeight = 252;
    const paddingLeft = 64;
    const paddingRight = 22;
    const paddingTop = 28;
    const paddingBottom = 48;

    const chartWidth = svgWidth - paddingLeft - paddingRight;
    const chartHeight = svgHeight - paddingTop - paddingBottom;
    const baselineY = svgHeight - paddingBottom;

    const values = data.map((item) => {
      const n = Number(item?.[valueKey]);
      return Number.isFinite(n) ? Math.max(n, 0) : 0;
    });

    const rawMax = Math.max(...values, 0);
    const domainMax = rawMax > 0 ? rawMax * 1.15 : 100;

    const slotWidth = chartWidth / data.length;
    const barWidth = Math.min(58, Math.max(26, slotWidth * 0.48));

    const bars = data.map((item, idx) => {
      const val = values[idx];
      const barRatio = domainMax > 0 ? val / domainMax : 0;
      const barHeight = val > 0 ? Math.max(barRatio * chartHeight, 6) : 2;
      const centerX = paddingLeft + slotWidth * idx + slotWidth / 2;
      const x = centerX - barWidth / 2;
      const y = baselineY - barHeight;
      const color = item?.[colorKey] || defaultColor;

      return {
        index: idx,
        label: item?.[labelKey] || '',
        subLabel: item?.[subLabelKey] || '',
        tooltipTitle: item?.tooltipTitle || item?.[labelKey] || '',
        tooltipMeta: item?.tooltipMeta || [],
        val,
        x,
        y,
        centerX,
        barWidth,
        slotLeft: paddingLeft + slotWidth * idx,
        slotWidth,
        barHeight,
        color,
        pathD: buildRoundedTopBarPath(x, y, barWidth, barHeight, 9)
      };
    });

    const yTicks = [0, domainMax / 3, (domainMax * 2) / 3, domainMax];

    return {
      svgWidth,
      svgHeight,
      paddingLeft,
      paddingRight,
      paddingTop,
      paddingBottom,
      chartHeight,
      baselineY,
      domainMax,
      bars,
      yTicks
    };
  }, [data, labelKey, valueKey, subLabelKey, colorKey, defaultColor]);

  if (!geometry) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '240px', color: '#94A3B8', fontSize: '0.86rem' }}>
        {emptyMessage}
      </div>
    );
  }

  const {
    svgWidth,
    svgHeight,
    paddingLeft,
    paddingRight,
    chartHeight,
    baselineY,
    domainMax,
    bars,
    yTicks
  } = geometry;

  const hoveredBar = hoveredIndex !== null ? bars[hoveredIndex] : null;
  const tooltipPlaceBelow = hoveredBar ? hoveredBar.y < 95 : false;
  const tooltipTransformX = hoveredBar
    ? hoveredBar.centerX > svgWidth - 130
      ? '-85%'
      : hoveredBar.centerX < paddingLeft + 90
        ? '-15%'
        : '-50%'
    : '-50%';

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      {hoveredBar && (
        <div
          style={{
            position: 'absolute',
            left: `${(hoveredBar.centerX / svgWidth) * 100}%`,
            top: `${(hoveredBar.y / svgHeight) * 100}%`,
            transform: tooltipPlaceBelow
              ? `translate(${tooltipTransformX}, 14px)`
              : `translate(${tooltipTransformX}, calc(-100% - 12px))`,
            pointerEvents: 'none',
            zIndex: 20,
            minWidth: '170px',
            backgroundColor: 'rgba(255, 255, 255, 0.96)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(226, 232, 240, 0.95)',
            borderRadius: '14px',
            padding: '0.6rem 0.85rem',
            boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.12), 0 4px 10px -2px rgba(15, 23, 42, 0.05)',
            transition: 'left 0.12s ease, top 0.12s ease'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.2rem' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: hoveredBar.color }} />
            <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#475569' }}>
              {hoveredBar.tooltipTitle}
            </span>
          </div>
          <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0F172A', fontFamily: 'monospace', letterSpacing: '-0.02em' }}>
            {valueFormatter(hoveredBar.val)}
          </div>
          {hoveredBar.subLabel && (
            <div style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748B', marginTop: '0.12rem' }}>
              {hoveredBar.subLabel}
            </div>
          )}
          {hoveredBar.tooltipMeta.length > 0 && (
            <div style={{ marginTop: '0.35rem', paddingTop: '0.35rem', borderTop: '1px solid rgba(226, 232, 240, 0.8)', display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
              {hoveredBar.tooltipMeta.map((m, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', fontSize: '0.7rem', color: '#64748B' }}>
                  <span>{m.label}</span>
                  <span style={{ fontWeight: 700, color: '#334155' }}>{m.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        width="100%"
        height="100%"
        style={{ display: 'block', overflow: 'visible', minHeight: '225px' }}
        onMouseLeave={() => setHoveredIndex(null)}
      >
        <defs>
          {bars.map((bar) => (
            <linearGradient key={bar.index} id={`col-grad-${bar.index}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={bar.color} stopOpacity="0.98" />
              <stop offset="100%" stopColor={bar.color} stopOpacity="0.72" />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal dashed gridlines & Y-axis labels */}
        {yTicks.map((tick, idx) => {
          const y = baselineY - (tick / domainMax) * chartHeight;
          const isBaseline = idx === 0;
          return (
            <g key={idx}>
              <line
                x1={paddingLeft}
                y1={y}
                x2={svgWidth - paddingRight}
                y2={y}
                stroke={isBaseline ? 'rgba(148, 163, 184, 0.4)' : 'rgba(148, 163, 184, 0.22)'}
                strokeDasharray={isBaseline ? undefined : '3 4'}
                strokeWidth="1"
              />
              <text
                x={paddingLeft - 10}
                y={y + 4}
                textAnchor="end"
                fill="#64748B"
                fontSize="10.5"
                fontWeight="600"
              >
                {axisFormatter(tick)}
              </text>
            </g>
          );
        })}

        {/* Vertical columns */}
        {bars.map((bar) => {
          const isHovered = hoveredIndex === bar.index;
          const isDimmed = hoveredIndex !== null && !isHovered;

          return (
            <g
              key={bar.label + bar.index}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredIndex(bar.index)}
            >
              {/* Full-slot invisible hit zone for easy hovering */}
              <rect
                x={bar.slotLeft}
                y={0}
                width={bar.slotWidth}
                height={baselineY}
                fill="transparent"
              />

              {/* Subtle hover track highlight */}
              {isHovered && (
                <rect
                  x={bar.x - 5}
                  y={14}
                  width={bar.barWidth + 10}
                  height={baselineY - 14}
                  rx="12"
                  fill="rgba(241, 245, 249, 0.7)"
                />
              )}

              {/* Animated column bar */}
              <g
                style={{
                  transformBox: 'fill-box',
                  transformOrigin: 'center bottom',
                  transform: mounted ? (isHovered ? 'scaleY(1.03)' : 'scaleY(1)') : 'scaleY(0.05)',
                  opacity: mounted ? (isDimmed ? 0.45 : 1) : 0,
                  transition: `transform 0.5s cubic-bezier(0.16, 1, 0.3, 1) ${bar.index * 55}ms, opacity 0.25s ease`
                }}
              >
                <path
                  d={bar.pathD}
                  fill={`url(#col-grad-${bar.index})`}
                  style={{
                    filter: isHovered ? 'drop-shadow(0 6px 12px rgba(15, 23, 42, 0.14))' : 'none',
                    transition: 'filter 0.2s ease'
                  }}
                />
              </g>

              {/* Compact value label above bar */}
              <text
                x={bar.centerX}
                y={Math.max(bar.y - 8, 12)}
                textAnchor="middle"
                fill={isHovered ? '#0F172A' : '#475569'}
                fontSize="10.5"
                fontWeight="700"
                style={{
                  opacity: mounted ? (isDimmed ? 0.45 : 1) : 0,
                  transition: 'opacity 0.3s ease, fill 0.2s ease'
                }}
              >
                {axisFormatter(bar.val)}
              </text>

              {/* Category label */}
              <text
                x={bar.centerX}
                y={baselineY + 18}
                textAnchor="middle"
                fill={isHovered ? '#0F172A' : '#334155'}
                fontSize="11"
                fontWeight={isHovered ? '700' : '600'}
              >
                {bar.label}
              </text>

              {/* Sub-label */}
              {bar.subLabel && (
                <text
                  x={bar.centerX}
                  y={baselineY + 34}
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="9.5"
                  fontWeight="500"
                >
                  {bar.subLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export default React.memo(SVGColumnChart);
