import React, { useState } from 'react';

export const formatCompactAxis = (val) => {
  if (val === null || val === undefined || isNaN(val)) return '0';
  const num = Number(val);
  if (num === 0) return '0';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';

  if (abs >= 1_000_000_000) {
    const d = abs / 1_000_000_000;
    return `${sign}${d >= 100 ? Math.round(d) : Number(d.toFixed(1))}B`;
  }
  if (abs >= 1_000_000) {
    const d = abs / 1_000_000;
    return `${sign}${d >= 100 ? Math.round(d) : Number(d.toFixed(1))}M`;
  }
  if (abs >= 1_000) {
    const d = abs / 1_000;
    return `${sign}${d >= 100 ? Math.round(d) : Number(d.toFixed(1))}k`;
  }
  return `${sign}${Math.round(abs)}`;
};

const SVGLineChart = ({
  data = [],
  dataKey = 'value',
  labelKey = 'label',
  strokeColor = '#3b82f6',
  fillGradientId = 'blue-gradient',
  fillColorStart = 'rgba(59, 130, 246, 0.3)',
  fillColorEnd = 'rgba(59, 130, 246, 0)',
  tooltipSuffix = '',
  formatter = (val) => val.toLocaleString(),
  axisFormatter = (val) => formatCompactAxis(val),
  paddingLeft = 68,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  if (!data || data.length === 0) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '220px', color: 'var(--text-muted)' }}>
        No trend data available.
      </div>
    );
  }

  // Width and Height in coordinate space
  const svgWidth = 600;
  const svgHeight = 220;

  const paddingRight = 20;
  const paddingTop = 25;
  const paddingBottom = 35;

  const chartWidth = svgWidth - paddingLeft - paddingRight;
  const chartHeight = svgHeight - paddingTop - paddingBottom;

  // Extract and sanitize numeric values
  const values = data.map(item => {
    const n = Number(item?.[dataKey]);
    return Number.isFinite(n) ? n : 0;
  });
  const labels = data.map(item => item?.[labelKey] || '');

  const rawMax = Math.max(...values);
  const rawMin = Math.min(...values);
  let domainMax = Math.max(rawMax, 0);
  let domainMin = Math.min(rawMin, 0);

  if (domainMax === domainMin) {
    domainMax = 10;
    domainMin = 0;
  }

  // Keep bottom baseline pinned at 0 when all values are non-negative
  const valRange = domainMax - domainMin;
  const adjustedMax = domainMax + valRange * 0.1;
  const adjustedMin = domainMin < 0 ? domainMin - valRange * 0.1 : 0;
  const adjustedRange = Math.max(adjustedMax - adjustedMin, 1);

  // Helper to map data index to X coordinate
  const getX = (index) => {
    if (data.length <= 1) return paddingLeft + chartWidth / 2;
    return paddingLeft + (index / (data.length - 1)) * chartWidth;
  };

  // Helper to map data value to Y coordinate
  const getY = (val) => {
    const safeVal = Number.isFinite(Number(val)) ? Number(val) : 0;
    const scale = chartHeight / adjustedRange;
    return svgHeight - paddingBottom - (safeVal - adjustedMin) * scale;
  };

  // Generate points for the path
  const points = data.map((item, index) => ({
    x: getX(index),
    y: getY(values[index]),
    val: values[index],
    label: labels[index]
  }));

  // Build the path string
  let pathD = '';
  let areaD = '';

  if (points.length === 1) {
    const p = points[0];
    const xStart = paddingLeft;
    const xEnd = svgWidth - paddingRight;
    const yBottom = getY(Math.max(adjustedMin, Math.min(0, adjustedMax)));
    pathD = `M ${xStart} ${p.y} L ${xEnd} ${p.y}`;
    areaD = `${pathD} L ${xEnd} ${yBottom} L ${xStart} ${yBottom} Z`;
  } else if (points.length > 1) {
    pathD = `M ${points[0].x} ${points[0].y} ` + points.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ');
    const yBottom = getY(Math.max(adjustedMin, Math.min(0, adjustedMax)));
    areaD = `${pathD} L ${points[points.length - 1].x} ${yBottom} L ${points[0].x} ${yBottom} Z`;
  }

  // Zero reference line
  const zeroY = getY(0);
  const showZeroLine = adjustedMin < 0 && adjustedMax > 0;

  // Y-Axis tick values (clean evenly spaced ticks starting at adjustedMin = 0 for non-negative data)
  const yTicks = adjustedMin >= 0
    ? [0, adjustedMax / 3, (adjustedMax * 2) / 3, adjustedMax]
    : [adjustedMin, (adjustedMin + adjustedMax) / 2, adjustedMax];

  const handleMouseMove = (e, index, point) => {
    setHoveredIndex(index);
    setTooltipPos({ x: point.x, y: point.y });
  };

  const labelStep = points.length <= 10 ? 1 : Math.ceil(points.length / 8);

  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] : null;
  const tooltipPlaceBelow = hoveredPoint ? hoveredPoint.y < 85 : false;
  const tooltipTransformX = hoveredPoint
    ? hoveredPoint.x > svgWidth - 110
      ? '-88%'
      : hoveredPoint.x < paddingLeft + 60
        ? '-12%'
        : '-50%'
    : '-50%';

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      {/* Tooltip Portal */}
      {hoveredPoint && (
        <div
          className="chart-tooltip-portal"
          style={{
            left: `${(hoveredPoint.x / svgWidth) * 100}%`,
            top: `${(hoveredPoint.y / svgHeight) * 100}%`,
            transform: `translate(${tooltipTransformX}, ${tooltipPlaceBelow ? '14px' : 'calc(-100% - 14px)'})`,
            opacity: 1,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          <div style={{ fontWeight: 600, color: '#CBD5E1', marginBottom: '2px', fontSize: '0.72rem' }}>
            {hoveredPoint.label}
          </div>
          <div style={{ color: hoveredPoint.val >= 0 ? '#4ADE80' : '#F87171', fontSize: '0.88rem', fontWeight: 700 }}>
            {hoveredPoint.val > 0 ? '+' : ''}{formatter(hoveredPoint.val)}{tooltipSuffix}
          </div>
        </div>
      )}

      <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} width="100%" height="100%" style={{ overflow: 'visible' }}>
        <defs>
          <linearGradient id={fillGradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fillColorStart} />
            <stop offset="100%" stopColor={fillColorEnd} />
          </linearGradient>
          <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor={strokeColor} floodOpacity="0.15" />
          </filter>
        </defs>

        {/* Grid lines (horizontal) */}
        {yTicks.map((tick, i) => (
          <line
            key={i}
            x1={paddingLeft}
            y1={getY(tick)}
            x2={svgWidth - paddingRight}
            y2={getY(tick)}
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
        ))}

        {/* Y Axis Reference values */}
        {yTicks.map((tick, i) => (
          <text
            key={i}
            x={paddingLeft - 8}
            y={getY(tick) + 4}
            fill="var(--text-muted)"
            fontSize="10"
            textAnchor="end"
            fontWeight="500"
          >
            {axisFormatter(tick)}
          </text>
        ))}

        {/* Y=0 Reference Line */}
        {showZeroLine && (
          <line
            x1={paddingLeft}
            y1={zeroY}
            x2={svgWidth - paddingRight}
            y2={zeroY}
            stroke="var(--text-muted)"
            strokeWidth="1.5"
            strokeDasharray="2 2"
            opacity="0.6"
          />
        )}

        {/* Area fill */}
        {areaD && (
          <path
            d={areaD}
            fill={`url(#${fillGradientId})`}
            opacity="0.85"
            style={{ transition: 'd 0.3s' }}
          />
        )}

        {/* Line stroke */}
        {pathD && (
          <path
            d={pathD}
            fill="none"
            stroke={strokeColor}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter="url(#shadow)"
            style={{ transition: 'd 0.3s' }}
          />
        )}

        {/* X Axis Labels */}
        {points.map((p, i) => (
          (i % labelStep === 0 || (i === points.length - 1 && (points.length - 1) % labelStep >= Math.ceil(labelStep / 2))) && (
            <text
              key={i}
              x={p.x}
              y={svgHeight - paddingBottom + 18}
              fill="var(--text-muted)"
              fontSize="10"
              textAnchor="middle"
              fontWeight="500"
            >
              {p.label}
            </text>
          )
        ))}

        {/* Interactive points */}
        {points.map((p, i) => (
          <g key={i}>
            {/* Transparent hover catcher circle */}
            <circle
              cx={p.x}
              cy={p.y}
              r="15"
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onMouseEnter={(e) => handleMouseMove(e, i, p)}
              onMouseMove={(e) => handleMouseMove(e, i, p)}
              onMouseLeave={() => setHoveredIndex(null)}
            />
            {/* Visual circle dot */}
            <circle
              cx={p.x}
              cy={p.y}
              r={hoveredIndex === i ? 6 : 4}
              fill={hoveredIndex === i ? strokeColor : 'var(--bg-secondary)'}
              stroke={strokeColor}
              strokeWidth="2"
              className="svg-chart-interactive-point"
              style={{ pointerEvents: 'none' }}
            />
          </g>
        ))}
      </svg>
    </div>
  );
};

export default React.memo(SVGLineChart);
