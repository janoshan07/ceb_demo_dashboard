import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Upload, FileSpreadsheet, CheckCircle, AlertTriangle, XCircle,
  FileText, Loader, Trash2, Eye,
  Check, RefreshCw, Layers, Zap, User, Info, Search, SlidersHorizontal,
  Database, Clock, CloudUpload, Pencil, X, Save, ArrowLeft, Archive,
  Calendar, MapPin, Download, Bell, Sun, Moon, ShieldCheck, ExternalLink
} from 'lucide-react';

// Helper to automatically derive L-Code based on solarType and tariffType
export const validateAndFormatMobileNo = (raw) => {
  if (!raw || !String(raw).trim()) {
    return { valid: false, formatted: '', error: 'Mobile Number is missing' };
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    return { valid: false, formatted: str, error: 'Mobile Number must contain digits only' };
  }
  if (str.startsWith('0')) {
    if (str.length !== 10) {
      return { valid: false, formatted: str, error: 'Mobile Number starting with 0 must be exactly 10 digits' };
    }
    return { valid: true, formatted: str, error: null };
  } else {
    if (str.length !== 9) {
      return { valid: false, formatted: str, error: 'Mobile Number without leading 0 must be exactly 9 digits' };
    }
    return { valid: true, formatted: '0' + str, error: null };
  }
};

export const normalizeTariffType = (val) => {
  if (!val) return '';
  const clean = String(val).trim().toUpperCase();
  if (clean.includes('FIX')) return 'Fix';
  if (clean.includes('VAR')) return 'Variable';
  return String(val).trim();
};

export const normalizeSolarTypeOption = (val) => {
  if (!val) return '';
  const clean = String(val).trim().toLowerCase().replace(/[\s\-_]+/g, ' ');
  if (clean.includes('metering') || clean === 'metering') return 'Net Metering';
  if (clean.includes('plus plus') || clean === 'plus plus' || clean.includes('plusplus')) return 'Net Plus Plus';
  if (clean.includes('plus') || clean === 'plus') return 'Net Plus';
  if (clean.includes('accounting') || clean === 'accounting') return 'Net Accounting';
  return String(val).trim();
};

export const deriveLCode = (solarType, tariffType) => {
  if (!solarType || !tariffType) return '';

  const cleanSolar = solarType.trim().toLowerCase().replace(/[\s\-_]+/g, ' ');
  let normSolar = '';
  if (cleanSolar.includes('metering') || cleanSolar === 'metering') {
    normSolar = 'Net Metering';
  } else if (cleanSolar.includes('plus plus') || cleanSolar === 'plus plus' || cleanSolar.includes('plusplus') || cleanSolar === 'plusplus') {
    normSolar = 'Net Plus Plus';
  } else if (cleanSolar.includes('plus') || cleanSolar === 'plus') {
    normSolar = 'Net Plus';
  } else if (cleanSolar.includes('accounting') || cleanSolar === 'accounting') {
    normSolar = 'Net Accounting';
  }

  const cleanTariff = tariffType.trim().toUpperCase();
  const isFixed = cleanTariff.includes('FIX');
  const isVariable = cleanTariff.includes('VAR');

  if (isFixed) {
    if (normSolar === 'Net Accounting') return 'L5001';
    if (normSolar === 'Net Plus') return 'L5002';
    if (normSolar === 'Net Plus Plus') return 'L5005';
  } else if (isVariable) {
    if (['Net Accounting', 'Net Plus', 'Net Plus Plus', 'Net Metering'].includes(normSolar)) {
      return 'L5006';
    }
  }
  return '';
};

// Returns true if the Account No is empty/blank
export const isAccountEmpty = (acc) => {
  return acc === undefined || acc === null || String(acc).trim() === '';
};

// Returns true if the Account No is non-empty but contains non-numeric or wrong-length characters
export const isAccountInvalid = (acc) => {
  if (isAccountEmpty(acc)) return false; // empty is handled separately
  const clean = String(acc).trim();
  return !/^\d+$/.test(clean) || clean.length !== 10;
};

// ── Agreement Expiry helpers (Step 6 — Agreement Expiry Review) ──────────────
// Parses the flexible date strings carried on comparison rows (ISO "yyyy-MM-dd"
// preferred, with day-first "dd/MM/yyyy"-style fallbacks) into a UTC Date, or null.
export const parseFlexibleDate = (val) => {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  if (!s || s === '—') return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    const a = +m[1], b = +m[2];
    // Day-first by default; swap when the first segment can only be a month.
    const [day, month] = b > 12 && a <= 12 ? [b, a] : [a, b];
    if (month >= 1 && month <= 12) return new Date(Date.UTC(+m[3], month - 1, day));
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};

// Agreement Expiry = Agreement Date + 7 years.
export const computeAgreementExpiry = (agreementDate) => {
  const d = parseFlexibleDate(agreementDate);
  if (!d) return null;
  return new Date(Date.UTC(d.getUTCFullYear() + 7, d.getUTCMonth(), d.getUTCDate()));
};

// Categorizes an agreement expiry date against the uploaded billing month window:
// EXPIRED (before the billing month), EXPIRING_SOON (within it), ACTIVE (after it).
export const agreementExpiryStatus = (expiry, billingMonthStart, billingMonthEnd) => {
  if (!expiry) return 'UNKNOWN';
  if (expiry < billingMonthStart) return 'EXPIRED';
  
  const limitDate = new Date(billingMonthStart);
  limitDate.setUTCMonth(limitDate.getUTCMonth() + 2);
  
  if (expiry < limitDate) return 'EXPIRING_SOON';
  return 'ACTIVE';
};

// ═══════════════════════════════════════════════════════════════════════════
//  WIZARD STEP INDICATOR
// ═══════════════════════════════════════════════════════════════════════════
const WizardStepBar = ({ currentStep, steps, sessionStage, onStepClick, isStepAccessible }) => {
  const stageOrder = ['PENDING_MASTER', 'MASTER_APPROVED', 'CEB_APPROVED', 'NGEN_APPROVED', 'NPAY_APPROVED', 'MAIN_DATASET_GENERATED', 'MAIN_DATASET_APPROVED', 'MASTER_COMPARISON_GENERATED', 'MASTER_COMPARISON_APPROVED', 'COMPLETED'];
  const stageIdx = stageOrder.indexOf(sessionStage);
  // Map stage index to the last fully completed step; generated datasets keep their review step active.
  const completedUpTo = stageIdx <= 4 ? stageIdx : stageIdx === 5 ? 4 : stageIdx <= 7 ? 5 : 6;

  return (
    <div className="upload-wizard-stepper" style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: '2.5rem', padding: '0 0.5rem' }}>
      {steps.map((step, i) => {
        const stepNum = i + 1;
        const isActive = currentStep === stepNum;
        const isDone = completedUpTo >= stepNum;
        const isAccessible = isStepAccessible ? isStepAccessible(stepNum) : stepNum === 1;

        return (
          <React.Fragment key={i}>
            <div
              className="upload-wizard-step"
              onClick={() => isAccessible && onStepClick && onStepClick(stepNum)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                flex: '0 0 auto',
                cursor: isAccessible ? 'pointer' : 'not-allowed',
                opacity: 1,
                transition: 'all 0.3s ease'
              }}
            >
              <div style={{
                width: 46, height: 46, borderRadius: '14px',
                background: isDone ? '#ECFDF5' : isActive ? '#007AFF' : '#F1F5F9',
                border: isActive ? '2px solid #0056CC' : isDone ? '1.5px solid #A7F3D0' : '1.5px solid #E2E8F0',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: isDone ? '#059669' : isActive ? '#FFFFFF' : '#64748B',
                fontWeight: 800, fontSize: '1rem',
                boxShadow: isActive ? '0 4px 14px rgba(0, 122, 255, 0.25)' : 'none',
                transition: 'all 0.3s ease'
              }}>
                {isDone ? <Check size={20} /> : stepNum}
              </div>
              <div style={{
                marginTop: '0.65rem', fontSize: '0.8rem', fontWeight: isActive ? 800 : 600, textAlign: 'center',
                color: isActive ? '#007AFF' : isDone ? '#059669' : '#64748B',
                whiteSpace: 'nowrap', letterSpacing: '-0.01em'
              }}>{step.label}</div>
            </div>
            {i < steps.length - 1 && (
              <div className="upload-wizard-connector" style={{
                height: 3, flex: 1,
                borderRadius: '9999px',
                background: isDone ? '#34C759' : isActive ? 'linear-gradient(90deg, #007AFF, #BAE6FD)' : '#E2E8F0',
                marginTop: -24, marginInline: '0.75rem', transition: 'all 0.4s ease'
              }} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  FILE DROP ZONE
// ═══════════════════════════════════════════════════════════════════════════
const FileDropZone = ({ onFileSelected, file, hint, accept = '.xlsx,.xls', disabled = false, requiredColumns = 15 }) => {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);

  const handleDrop = (e) => {
    e.preventDefault(); setDragging(false);
    if (disabled) return;
    const f = e.dataTransfer.files[0];
    if (f) onFileSelected(f);
  };
  const handleDragOver = (e) => { e.preventDefault(); if (!disabled) setDragging(true); };
  const handleDragLeave = () => setDragging(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div
        onClick={() => !disabled && inputRef.current?.click()}
        onDrop={handleDrop} onDragOver={handleDragOver} onDragLeave={handleDragLeave}
        style={{
          border: `2px dashed ${dragging ? '#007AFF' : file ? '#34C759' : '#CBD5E1'}`,
          borderRadius: 24, padding: '3.5rem 2rem', textAlign: 'center',
          cursor: disabled ? 'not-allowed' : 'pointer',
          background: dragging
            ? '#EFF6FF'
            : file
              ? '#F0FDF4'
              : '#F8FAFC',
          boxShadow: dragging ? '0 0 24px rgba(0, 122, 255, 0.15)' : '0 2px 8px rgba(15, 23, 42, 0.03)',
          transition: 'all 0.25s ease', opacity: disabled ? 0.5 : 1
        }}
      >
        <input ref={inputRef} type="file" accept={accept} style={{ display: 'none' }}
          onChange={e => e.target.files[0] && onFileSelected(e.target.files[0])} />
        {file ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
            <div style={{ width: 60, height: 60, borderRadius: 18, background: '#ECFDF5', border: '1px solid #A7F3D0', boxShadow: '0 4px 14px rgba(16,185,129,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FileSpreadsheet size={30} color="#059669" />
            </div>
            <div style={{ fontWeight: 800, color: '#0F172A', fontSize: '1.15rem' }}>{file.name}</div>
            <div style={{ fontSize: '0.84rem', color: '#64748B' }}>{(file.size / 1024).toFixed(1)} KB · Click or drag to change file</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: 64, height: 64, borderRadius: 20,
              background: 'linear-gradient(135deg, #007AFF 0%, #0051FF 100%)',
              boxShadow: '0 6px 20px rgba(0, 122, 255, 0.3)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              marginBottom: '0.35rem'
            }}>
              <CloudUpload size={30} color="white" />
            </div>
            <div style={{ fontWeight: 800, color: '#0F172A', fontSize: '1.25rem', letterSpacing: '-0.02em' }}>
              Drag & drop your Excel file here
            </div>
            <div style={{ fontSize: '0.9rem', color: '#64748B' }}>
              or click to <span style={{ color: '#007AFF', fontWeight: 700, textDecoration: 'underline' }}>browse file</span>
            </div>
            <div style={{ fontSize: '0.82rem', color: '#64748B', fontWeight: 500 }}>
              Supports <strong style={{ color: '#0F172A' }}>.xlsx / .xls</strong>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.5rem', fontSize: '0.76rem', color: '#059669', background: '#ECFDF5', border: '1px solid #A7F3D0', padding: '0.4rem 1rem', borderRadius: 9999, fontWeight: 600 }}>
              <CheckCircle size={13} color="#059669" />
              <span>Verified encrypted CEB import pipeline</span>
            </div>
          </div>
        )}
      </div>

      {/* Feature info cards below dropzone */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
        <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.75)', borderRadius: 18, padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.85rem', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
          <div style={{ width: 42, height: 42, borderRadius: 12, background: 'rgba(0, 122, 255, 0.08)', border: '1px solid rgba(0, 122, 255, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <FileSpreadsheet size={20} color="#007AFF" />
          </div>
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>{requiredColumns} Required Columns</div>
            <div style={{ fontSize: '0.74rem', color: '#64748B' }}>Must be included</div>
          </div>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.75)', borderRadius: 18, padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.85rem', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
          <div style={{ width: 42, height: 42, borderRadius: 12, background: 'rgba(52, 199, 89, 0.08)', border: '1px solid rgba(52, 199, 89, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <ShieldCheck size={20} color="#34C759" />
          </div>
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>Unique 10-digit Account No</div>
            <div style={{ fontSize: '0.74rem', color: '#64748B' }}>No duplicates allowed</div>
          </div>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.75)', borderRadius: 18, padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.85rem', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
          <div style={{ width: 42, height: 42, borderRadius: 12, background: 'rgba(88, 86, 214, 0.08)', border: '1px solid rgba(88, 86, 214, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <FileText size={20} color="#5856D6" />
          </div>
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>Excel Format Only</div>
            <div style={{ fontSize: '0.74rem', color: '#64748B' }}>.xlsx or .xls files</div>
          </div>
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.75)', borderRadius: 18, padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.85rem', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
          <div style={{ width: 42, height: 42, borderRadius: 12, background: 'rgba(255, 149, 0, 0.08)', border: '1px solid rgba(255, 149, 0, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Database size={20} color="#FF9500" />
          </div>
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0F172A' }}>Maximum File Size</div>
            <div style={{ fontSize: '0.74rem', color: '#64748B' }}>50 MB per file</div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  STAT CARD (Image 2 Modern Style)
// ═══════════════════════════════════════════════════════════════════════════
const StatCard = ({ label, value, color, icon, subtitle }) => {
  const [hovered, setHovered] = useState(false);
  const badgeColor = color && color !== 'white' ? color : '#007AFF';

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        background: '#FFFFFF',
        border: `1px solid ${hovered ? 'rgba(0, 122, 255, 0.4)' : 'rgba(226, 232, 240, 0.75)'}`,
        borderRadius: 20,
        padding: '1.1rem 1.3rem',
        display: 'flex',
        alignItems: 'center',
        gap: '0.9rem',
        boxShadow: hovered ? '0 10px 24px -4px rgba(15, 23, 42, 0.08)' : '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)',
        transform: hovered ? 'translateY(-2px)' : 'none',
        transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        height: '100%',
        minHeight: '84px',
        boxSizing: 'border-box',
        overflow: 'hidden'
      }}
    >
      <div style={{
        width: 44,
        height: 44,
        borderRadius: 14,
        background: `${badgeColor}14`,
        border: `1px solid ${badgeColor}30`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: badgeColor,
        flexShrink: 0
      }}>
        {icon}
      </div>
      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div
          title={label}
          style={{
            fontSize: '0.72rem',
            color: '#64748B',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          {label}
        </div>
        <div style={{
          fontSize: '1.45rem',
          fontWeight: 800,
          color: '#0F172A',
          marginTop: '0.15rem',
          lineHeight: 1.1,
          fontFamily: 'monospace, sans-serif'
        }}>
          {value !== undefined && value !== null ? value : 0}
        </div>
        {subtitle && <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{subtitle}</div>}
      </div>
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  STATUS BADGE
// ═══════════════════════════════════════════════════════════════════════════
const StatusBadge = ({ status }) => {
  const cfg = {
    VALID: { bg: 'rgba(16,185,129,0.15)', color: '#10b981', label: 'Valid' },
    ERROR: { bg: 'rgba(239,68,68,0.15)', color: '#ef4444', label: 'Error' },
    WARNING: { bg: 'rgba(245,158,11,0.15)', color: '#f59e0b', label: 'Warning' },
    MULTIPLE_PAYMENT: { bg: 'rgba(99,102,241,0.15)', color: '#818cf8', label: 'Multiple Payment' },
    DUPLICATE: { bg: 'rgba(236,72,153,0.15)', color: '#ec4899', label: 'Duplicate Record' },
    DUPLICATE_RECORD: { bg: 'rgba(236,72,153,0.15)', color: '#ec4899', label: 'Duplicate Record' },
  }[status] || { bg: '#F1F5F9', color: '#64748B', label: status };
  return (
    <span style={{ display: 'inline-block', padding: '0.15rem 0.55rem', borderRadius: 20, fontSize: '0.7rem', fontWeight: 700, background: cfg.bg, color: cfg.color }}>
      {cfg.label}
    </span>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════════════
//  SEARCH BAR COMPONENT
// ═══════════════════════════════════════════════════════════════════════════
const SearchBar = ({
  value,
  onChange,
  count,
  totalCount,
  placeholder = "Search Account No, Customer Name or Reference...",
  onToggleFilters,
  showFilters
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [localVal, setLocalVal] = useState(value || '');

  useEffect(() => {
    setLocalVal(value || '');
  }, [value]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (localVal !== (value || '')) {
        onChange(localVal);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [localVal, onChange, value]);

  const handleClear = () => {
    setLocalVal('');
    onChange('');
  };

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: '0.75rem',
      width: '100%',
      marginBottom: '1.25rem',
      flexWrap: 'wrap'
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        background: '#FFFFFF',
        border: isFocused ? '1.5px solid var(--primary)' : '1px solid var(--border)',
        borderRadius: '10px',
        padding: '0 1rem',
        height: '42px',
        boxSizing: 'border-box',
        flex: 1,
        maxWidth: '520px',
        position: 'relative',
        boxShadow: isFocused 
          ? '0 0 0 3px rgba(37, 99, 235, 0.12)' 
          : 'var(--shadow-sm)',
        transition: 'all 0.2s ease'
      }}>
        <Search 
          size={16} 
          color={isFocused ? 'var(--primary)' : 'var(--text-muted)'} 
          style={{ marginRight: '0.75rem', transition: 'color 0.2s', flexShrink: 0 }}
        />
        <input
          type="text"
          className="search-bar-input-override"
          value={localVal}
          onChange={(e) => setLocalVal(e.target.value)}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          placeholder={placeholder}
          style={{
            background: 'transparent',
            border: 'none',
            boxShadow: 'none',
            color: '#0F172A',
            fontSize: '0.85rem',
            outline: 'none',
            width: '100%',
            height: '100%',
            padding: 0,
            paddingRight: (localVal || count > 0) ? '6.5rem' : '0',
            fontFamily: 'inherit',
            lineHeight: 'normal'
          }}
        />
        
        {/* Right section inside input wrapper: Results count and clear button */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
          position: 'absolute',
          right: '0.85rem',
          pointerEvents: 'auto',
          zIndex: 2
        }}>
          {localVal && (
            <span style={{
              fontSize: '0.72rem',
              color: '#818cf8',
              background: 'rgba(99, 102, 241, 0.15)',
              padding: '0.2rem 0.55rem',
              borderRadius: '8px',
              fontWeight: 600,
              letterSpacing: '0.01em',
              whiteSpace: 'nowrap',
              transition: 'opacity 0.2s ease'
            }}>
              {count} {count === 1 ? 'result' : 'results'}
            </span>
          )}
          
          {localVal && (
            <button
              type="button"
              onClick={handleClear}
              style={{
                background: '#F1F5F9',
                border: 'none',
                color: '#64748B',
                cursor: 'pointer',
                width: '20px',
                height: '20px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                transition: 'all 0.2s ease',
                outline: 'none'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = '#FEE2E2';
                e.currentTarget.style.color = '#DC2626';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = '#F1F5F9';
                e.currentTarget.style.color = '#64748B';
              }}
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>
      
      {/* Filters Toggle Button */}
      {onToggleFilters && (
        <button
          type="button"
          onClick={onToggleFilters}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.5rem',
            background: showFilters ? 'rgba(37, 99, 235, 0.08)' : '#FFFFFF',
            border: `1px solid ${showFilters ? 'var(--primary)' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: '0 1.1rem',
            height: '42px',
            boxSizing: 'border-box',
            color: showFilters ? 'var(--primary)' : 'var(--text-secondary)',
            cursor: 'pointer',
            fontSize: '0.8rem',
            fontWeight: 600,
            transition: 'all 0.2s ease',
            boxShadow: showFilters ? '0 0 0 3px rgba(37, 99, 235, 0.12)' : 'var(--shadow-sm)'
          }}
          onMouseEnter={(e) => {
            if (!showFilters) {
              e.currentTarget.style.borderColor = 'var(--primary)';
              e.currentTarget.style.color = 'var(--primary)';
            }
          }}
          onMouseLeave={(e) => {
            if (!showFilters) {
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.color = 'var(--text-secondary)';
            }
          }}
        >
          <SlidersHorizontal size={14} />
          <span style={{ whiteSpace: 'nowrap' }}>Filters</span>
        </button>
      )}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  REUSABLE TABLE PAGINATION COMPONENT
// ═══════════════════════════════════════════════════════════════════════════
export const TablePagination = ({
  currentPage = 1,
  pageSize = 50,
  totalItems = 0,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100, 'ALL']
}) => {
  const isAll = pageSize === 'ALL' || (typeof pageSize === 'number' && pageSize >= totalItems);
  const effectiveSize = isAll ? Math.max(1, totalItems) : Number(pageSize);
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / effectiveSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const startItem = totalItems === 0 ? 0 : (safePage - 1) * effectiveSize + 1;
  const endItem = isAll ? totalItems : Math.min(safePage * effectiveSize, totalItems);

  if (totalItems <= 25 && pageSize === 50) return null;

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: '1rem',
      padding: '0.75rem 1.25rem',
      background: '#FFFFFF',
      borderTop: '1px solid var(--border)',
      borderRadius: '0 0 12px 12px',
      fontSize: '0.8rem',
      color: '#475569',
      marginTop: '-1px'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <span>
          Showing <strong style={{ color: '#0F172A' }}>{totalItems > 0 ? `${startItem}–${endItem}` : 0}</strong> of <strong style={{ color: '#0F172A' }}>{totalItems}</strong> entries
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginLeft: '0.5rem' }}>
          <span style={{ fontSize: '0.74rem', color: '#64748B' }}>Per page:</span>
          <select
            value={pageSize}
            onChange={(e) => {
              const val = e.target.value === 'ALL' ? 'ALL' : Number(e.target.value);
              onPageSizeChange(val);
              onPageChange(1);
            }}
            style={{
              background: '#F8FAFC',
              border: '1px solid var(--border)',
              borderRadius: '6px',
              color: '#0F172A',
              padding: '0.25rem 0.5rem',
              fontSize: '0.74rem',
              cursor: 'pointer',
              outline: 'none'
            }}
          >
            {pageSizeOptions.map(opt => (
              <option key={opt} value={opt} style={{ background: '#FFFFFF', color: '#1E293B' }}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          style={{
            padding: '0.35rem 0.75rem',
            borderRadius: '6px',
            border: '1px solid var(--border)',
            background: safePage <= 1 ? '#F8FAFC' : '#FFFFFF',
            color: safePage <= 1 ? 'var(--text-muted)' : 'var(--text-primary)',
            fontSize: '0.75rem',
            cursor: safePage <= 1 ? 'not-allowed' : 'pointer',
            fontWeight: 500,
            transition: 'all 0.15s ease'
          }}
        >
          Previous
        </button>

        <span style={{ padding: '0 0.5rem', fontSize: '0.75rem', color: '#475569' }}>
          Page <strong style={{ color: '#0F172A' }}>{safePage}</strong> of <strong style={{ color: '#0F172A' }}>{totalPages}</strong>
        </span>

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          style={{
            padding: '0.35rem 0.75rem',
            borderRadius: '6px',
            border: '1px solid var(--border)',
            background: safePage >= totalPages ? '#F8FAFC' : '#FFFFFF',
            color: safePage >= totalPages ? 'var(--text-muted)' : 'var(--text-primary)',
            fontSize: '0.75rem',
            cursor: safePage >= totalPages ? 'not-allowed' : 'pointer',
            fontWeight: 500,
            transition: 'all 0.15s ease'
          }}
        >
          Next
        </button>
      </div>
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  PREVIEW TABLE — Master Data
// ═══════════════════════════════════════════════════════════════════════════
const MasterDataTable = ({ rows, filterErrors, onCorrectRow, onDeleteRows, onKeepDuplicate }) => {
  const [expandedRow, setExpandedRow] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [showFilters, setShowFilters] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const allCount = rows.length;
  const validCount = rows.filter(r => r.status === 'VALID').length;
  const errorCount = rows.filter(r => r.status === 'ERROR').length;
  const warningCount = rows.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
  const duplicateCount = rows.filter(r => r.status === 'DUPLICATE').length;

  const searchedRows = rows.filter(r => {
    if (!searchText || searchText.trim() === '') return true;
    const q = searchText.trim().toLowerCase();
    const acc = String(r.accountNo || '').toLowerCase();
    const name = String(r.customerName || '').toLowerCase();
    const ref = String(r.refNo || '').toLowerCase();
    return acc.includes(q) || name.includes(q) || ref.includes(q);
  });

  const displayed = searchedRows.filter(r => {
    if (activeFilter === 'ALL') {
      return filterErrors ? r.status === 'ERROR' : true;
    }
    if (activeFilter === 'VALID') return r.status === 'VALID';
    if (activeFilter === 'ERROR') return r.status === 'ERROR';
    if (activeFilter === 'WARNING') return r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR');
    if (activeFilter === 'DUPLICATE') return r.status === 'DUPLICATE';
    return true;
  });

  const errorOrDuplicateRows = displayed.filter(r => r.status === 'ERROR' || r.status === 'DUPLICATE');
  const isAllSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.every(r => selectedKeys.has(r.rowNum || r.accountNo));
  const isSomeSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.some(r => selectedKeys.has(r.rowNum || r.accountNo)) && !isAllSelected;

  const renderCell = (val, prefix = '') => {
    if (val === undefined || val === null || String(val).trim() === '') {
      return <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>;
    }
    return prefix ? `${prefix}${val}` : String(val);
  };

  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchText, activeFilter, filterErrors]);

  const pagedRows = React.useMemo(() => {
    if (pageSize === 'ALL') return displayed;
    const start = (currentPage - 1) * pageSize;
    return displayed.slice(start, start + pageSize);
  }, [displayed, currentPage, pageSize]);

  React.useEffect(() => {
    setSelectedKeys(prev => {
      const next = new Set();
      const currentValidKeys = new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo));
      prev.forEach(k => {
        if (currentValidKeys.has(k)) next.add(k);
      });
      return next;
    });
  }, [rows, activeFilter, filterErrors, searchText]);

  function renderFilterTabs() {
    return (
      <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
        {[
          { key: 'ALL', label: 'All Records', count: allCount, color: '#4338CA' },
          { key: 'VALID', label: 'Valid Records', count: validCount, color: '#047857' },
          { key: 'ERROR', label: 'Errors', count: errorCount, color: '#B91C1C' },
          { key: 'WARNING', label: 'Warnings', count: warningCount, color: '#B45309' },
          { key: 'DUPLICATE', label: 'Duplicates', count: duplicateCount, color: '#BE185D' },
        ].map(tab => {
          const isSelected = activeFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveFilter(tab.key)}
              style={{
                padding: '0.5rem 1rem',
                borderRadius: 20,
                background: isSelected ? '#EFF6FF' : '#FFFFFF',
                border: `1px solid ${isSelected ? '#BFDBFE' : 'var(--border)'}`,
                color: isSelected ? '#1D4ED8' : 'var(--text-secondary)',
                cursor: 'pointer',
                fontSize: '0.8rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                boxShadow: isSelected ? 'var(--shadow-sm)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <span>{tab.label}</span>
              <span style={{
                background: isSelected ? '#FFFFFF' : '#F1F5F9',
                color: isSelected ? '#334155' : tab.color,
                padding: '0.1rem 0.45rem',
                borderRadius: 12,
                fontSize: '0.7rem',
                fontWeight: 800
              }}>{tab.count}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <SearchBar
        value={searchText}
        onChange={setSearchText}
        count={searchedRows.length}
        totalCount={rows.length}
        onToggleFilters={() => setShowFilters(!showFilters)}
        showFilters={showFilters}
      />
      {showFilters && renderFilterTabs()}
      {!displayed.length ? (
        <div style={{ textAlign: 'center', padding: '3.5rem', background: '#FFFFFF', borderRadius: 12, border: '1px solid var(--border)', color: '#475569', boxShadow: 'var(--shadow-sm)' }}>
          <CheckCircle size={44} color="#10b981" style={{ marginBottom: '0.75rem' }} />
          <div style={{ fontWeight: 600, color: '#0F172A', fontSize: '0.95rem' }}>No visible records found.</div>
        </div>
      ) : (
        <>
          {selectedKeys.size > 0 && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.2)',
          borderRadius: 12,
          padding: '0.75rem 1.25rem',
          marginBottom: '1rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          animation: 'fadeIn 0.2s ease'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171', fontSize: '0.85rem', fontWeight: 600 }}>
            <Trash2 size={16} />
            Selected {selectedKeys.size} {selectedKeys.size === 1 ? 'record' : 'records'} for deletion
          </div>
          <button
            onClick={() => {
              const rowsToDelete = displayed.filter(r => selectedKeys.has(r.rowNum || r.accountNo));
              onDeleteRows(rowsToDelete);
            }}
            style={{
              background: '#ef4444',
              border: 'none',
              color: 'white',
              borderRadius: 8,
              padding: '0.45rem 1.1rem',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: '0 4px 12px rgba(239, 68, 68, 0.25)'
            }}
          >
            Delete Selected ({selectedKeys.size})
          </button>
        </div>
      )}

      <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border)', background: '#FFFFFF', maxWidth: '100%', boxShadow: 'var(--shadow-sm)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border)' }}>
              <th style={{ width: '40px', padding: '0.65rem 0.85rem', textAlign: 'center' }}>
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  ref={el => {
                    if (el) el.indeterminate = isSomeSelected;
                  }}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedKeys(new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo)));
                    } else {
                      setSelectedKeys(new Set());
                    }
                  }}
                  style={{ cursor: 'pointer', width: 14, height: 14 }}
                />
              </th>
              {[
                'Row', 'Account No', 'Customer Name', 'Address', 'Ref. No.', 'Cost Code',
                'Mobile Number', 'Panel Capacity', 'Agreement Date', 'Bank Code', 'Branch Code',
                'Bank Account No', 'Type', 'Unit Rate', 'Fix/Variable', 'L-Code', 'Status', 'Actions'
              ].map(h => (
                <th key={h} style={{ padding: '0.65rem 0.85rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((row, i) => {
              const rowIndex = (currentPage - 1) * (pageSize === 'ALL' ? 0 : pageSize) + i;
              return (
              <React.Fragment key={rowIndex}>
                <tr
                  onClick={() => setExpandedRow(expandedRow === rowIndex ? null : rowIndex)}
                  style={{ borderBottom: '1px solid #E2E8F0', cursor: 'pointer', background: expandedRow === rowIndex ? '#EFF6FF' : rowIndex % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}
                >
                  <td style={{ textAlign: 'center', padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                    {(row.status === 'ERROR' || row.status === 'DUPLICATE') ? (
                      <input
                        type="checkbox"
                        checked={selectedKeys.has(row.rowNum || row.accountNo)}
                        onChange={(e) => {
                          const key = row.rowNum || row.accountNo;
                          setSelectedKeys(prev => {
                            const copy = new Set(prev);
                            if (e.target.checked) {
                              copy.add(key);
                            } else {
                              copy.delete(key);
                            }
                            return copy;
                          });
                        }}
                        style={{ cursor: 'pointer', width: 14, height: 14 }}
                      />
                    ) : null}
                  </td>
                  <td style={{ padding: '0.6rem 0.85rem', color: '#64748B' }}>{row.rowNum}</td>
                  <td style={{
                    padding: '0.6rem 0.85rem',
                    fontFamily: 'monospace',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    background: isAccountInvalid(row.accountNo) ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                    color: isAccountInvalid(row.accountNo) ? '#f87171' : 'inherit'
                  }}>
                    {renderCell(row.accountNo)}
                    {isAccountInvalid(row.accountNo) && <span style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 4px', borderRadius: 3, background: '#ef4444', color: 'white', fontWeight: 600 }}>Invalid</span>}
                  </td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.customerName)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{renderCell(row.customerAddress)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.refNo)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.costCode)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.mobileNo)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.panelCapacity)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.agreementDate)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.bankCode)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.branchCode)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.bankAccountNo)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.solarType)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{row.unitRate !== undefined && row.unitRate !== null && String(row.unitRate).trim() !== '' ? `LKR ${row.unitRate}` : <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.tariffType)}</td>
                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.billingMode)}</td>
                  <td style={{ padding: '0.6rem 0.85rem' }}><StatusBadge status={row.status} /></td>
                  <td style={{ padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                      <button onClick={() => onCorrectRow(row)} style={{ padding: '0.25rem 0.5rem', background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)', color: '#818cf8', borderRadius: 4, fontSize: '0.72rem', cursor: 'pointer', fontWeight: 600 }}>
                        Correct
                      </button>
                      {row.status === 'DUPLICATE' && onKeepDuplicate && (
                        <button onClick={() => onKeepDuplicate(row)} style={{ padding: '0.25rem 0.5rem', background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', borderRadius: 4, fontSize: '0.72rem', cursor: 'pointer', fontWeight: 600 }}>
                          Keep
                        </button>
                      )}
                      {(row.status === 'ERROR' || row.status === 'DUPLICATE') && onDeleteRows && (
                        <button onClick={() => onDeleteRows([row])} title="Delete this record" style={{ padding: '0.25rem 0.4rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', borderRadius: 4, fontSize: '0.72rem', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                          <Trash2 size={12} /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                {expandedRow === rowIndex && (row.status === 'DUPLICATE' || row.errors?.length > 0) && (
                  <tr style={{ background: 'rgba(239,68,68,0.04)' }}>
                    <td colSpan={19} style={{ padding: '0.75rem 1.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                        <AlertTriangle size={15} color="#ef4444" style={{ marginTop: 2, flexShrink: 0 }} />
                        <ul style={{ margin: 0, paddingLeft: '1rem', color: '#ef4444', fontSize: '0.78rem', lineHeight: 1.7 }}>
                          {row.status === 'DUPLICATE' && <li>{row.duplicateReason || 'Duplicate Account Number found'}</li>}
                          {row.errors?.map((e, ei) => <li key={ei}>{e}</li>)}
                        </ul>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <TablePagination
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={displayed.length}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
      />
      </>
      )}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  PREVIEW TABLE — CEB Assist
// ═══════════════════════════════════════════════════════════════════════════
const CebAssistTable = ({ rows, filterErrors, onCorrectRow, onDeleteRows, onKeepDuplicate }) => {
  const [expandedRow, setExpandedRow] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [showFilters, setShowFilters] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const allCount = rows.length;
  const validCount = rows.filter(r => r.status === 'VALID').length;
  const errorCount = rows.filter(r => r.status === 'ERROR').length;
  const warningCount = rows.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
  const duplicateCount = rows.filter(r => r.status === 'DUPLICATE').length;

  const searchedRows = rows.filter(r => {
    if (!searchText || searchText.trim() === '') return true;
    const q = searchText.trim().toLowerCase();
    const acc = String(r.accountNo || '').toLowerCase();
    const name = String(r.customerName || '').toLowerCase();
    const ref = String(r.refNo || '').toLowerCase();
    return acc.includes(q) || name.includes(q) || ref.includes(q);
  });

  const displayed = searchedRows.filter(r => {
    if (activeFilter === 'ALL') {
      return filterErrors ? r.status === 'ERROR' : true;
    }
    if (activeFilter === 'VALID') return r.status === 'VALID';
    if (activeFilter === 'ERROR') return r.status === 'ERROR';
    if (activeFilter === 'WARNING') return r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR');
    if (activeFilter === 'DUPLICATE') return r.status === 'DUPLICATE';
    return true;
  });

  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchText, activeFilter, filterErrors]);

  const pagedRows = React.useMemo(() => {
    if (pageSize === 'ALL') return displayed;
    const start = (currentPage - 1) * pageSize;
    return displayed.slice(start, start + pageSize);
  }, [displayed, currentPage, pageSize]);

  const errorOrDuplicateRows = displayed.filter(r => r.status === 'ERROR' || r.status === 'DUPLICATE');
  const isAllSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.every(r => selectedKeys.has(r.rowNum || r.accountNo));
  const isSomeSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.some(r => selectedKeys.has(r.rowNum || r.accountNo)) && !isAllSelected;

  React.useEffect(() => {
    setSelectedKeys(prev => {
      const next = new Set();
      const currentValidKeys = new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo));
      prev.forEach(k => {
        if (currentValidKeys.has(k)) next.add(k);
      });
      return next;
    });
  }, [rows, activeFilter, filterErrors, searchText]);

  function renderFilterTabs() {
    return (
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {[
          { key: 'ALL', label: 'All Records', count: allCount, color: '#475569' },
          { key: 'VALID', label: 'Valid Records', count: validCount, color: '#10b981' },
          { key: 'ERROR', label: 'Errors', count: errorCount, color: '#ef4444' },
          { key: 'WARNING', label: 'Warnings', count: warningCount, color: '#f59e0b' },
          { key: 'DUPLICATE', label: 'Duplicates', count: duplicateCount, color: '#ec4899' },
        ].map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveFilter(tab.key)}
            style={{
              padding: '0.45rem 0.9rem',
              borderRadius: 8,
              background: activeFilter === tab.key ? '#EFF6FF' : '#FFFFFF',
              border: `1px solid ${activeFilter === tab.key ? '#BFDBFE' : 'var(--border)'}`,
              color: activeFilter === tab.key ? '#1D4ED8' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.78rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              transition: 'all 0.2s ease'
            }}
          >
            <span>{tab.label}</span>
            <span style={{
              background: activeFilter === tab.key ? '#FFFFFF' : '#F1F5F9',
              color: activeFilter === tab.key ? '#334155' : tab.color,
              padding: '0.05rem 0.35rem',
              borderRadius: 20,
              fontSize: '0.68rem',
              fontWeight: 700
            }}>{tab.count}</span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div>
      <SearchBar
        value={searchText}
        onChange={setSearchText}
        count={searchedRows.length}
        totalCount={rows.length}
        onToggleFilters={() => setShowFilters(!showFilters)}
        showFilters={showFilters}
      />
      {showFilters && renderFilterTabs()}
      {!displayed.length ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
          <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
          <div style={{ fontWeight: 600 }}>No visible records found.</div>
        </div>
      ) : (
        <>

      {selectedKeys.size > 0 && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.2)',
          borderRadius: 10,
          padding: '0.75rem 1.25rem',
          marginBottom: '1rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          animation: 'fadeIn 0.2s ease'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171', fontSize: '0.85rem', fontWeight: 600 }}>
            <Trash2 size={16} />
            Selected {selectedKeys.size} record {selectedKeys.size === 1 ? 'record' : 'records'} for deletion
          </div>
          <button
            onClick={() => {
              const rowsToDelete = displayed.filter(r => selectedKeys.has(r.rowNum || r.accountNo));
              onDeleteRows(rowsToDelete);
            }}
            style={{
              background: '#ef4444',
              border: 'none',
              color: 'white',
              borderRadius: 8,
              padding: '0.45rem 1.1rem',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: '0 4px 12px rgba(239, 68, 68, 0.25)'
            }}
          >
            Delete Selected ({selectedKeys.size})
          </button>
        </div>
      )}

      <div style={{ overflowX: 'auto', borderRadius: 10, border: '1px solid var(--border-color)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
              <th style={{ width: '40px', padding: '0.65rem 0.85rem', textAlign: 'center' }}>
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  ref={el => {
                    if (el) el.indeterminate = isSomeSelected;
                  }}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedKeys(new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo)));
                    } else {
                      setSelectedKeys(new Set());
                    }
                  }}
                  style={{ cursor: 'pointer', width: 14, height: 14 }}
                />
              </th>
              {['Row', 'Account No', 'Prv. Rdg. Date', 'Crnt. Rdg. Date', 'Status', 'Actions'].map(h => (
                <th key={h} style={{ padding: '0.65rem 0.85rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((row, i) => {
              const rowIndex = (currentPage - 1) * (pageSize === 'ALL' ? 0 : pageSize) + i;
              return (
              <React.Fragment key={rowIndex}>
                <tr
                  onClick={() => setExpandedRow(expandedRow === rowIndex ? null : rowIndex)}
                  style={{ borderBottom: '1px solid #E2E8F0', cursor: 'pointer', background: expandedRow === rowIndex ? '#EFF6FF' : rowIndex % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}
                >
                  <td style={{ textAlign: 'center', padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                    {(row.status === 'ERROR' || row.status === 'DUPLICATE') ? (
                      <input
                        type="checkbox"
                        checked={selectedKeys.has(row.rowNum || row.accountNo)}
                        onChange={(e) => {
                          const key = row.rowNum || row.accountNo;
                          setSelectedKeys(prev => {
                            const copy = new Set(prev);
                            if (e.target.checked) {
                              copy.add(key);
                            } else {
                              copy.delete(key);
                            }
                            return copy;
                          });
                        }}
                        style={{ cursor: 'pointer', width: 14, height: 14 }}
                      />
                    ) : null}
                  </td>
                  <td style={{ padding: '0.6rem 0.85rem', color: '#64748B' }}>{row.rowNum}</td>
                  <td style={{
                    padding: '0.6rem 0.85rem',
                    fontFamily: 'monospace',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    background: isAccountInvalid(row.accountNo) ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                    color: isAccountInvalid(row.accountNo) ? '#f87171' : 'inherit'
                  }}>
                    {row.accountNo || <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>}
                    {isAccountInvalid(row.accountNo) && <span style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 4px', borderRadius: 3, background: '#ef4444', color: 'white', fontWeight: 600 }}>Invalid</span>}
                  </td>
                  <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>{row.prevReadingDate || '—'}</td>
                  <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>{row.currReadingDate || '—'}</td>
                  <td style={{ padding: '0.6rem 0.85rem' }}><StatusBadge status={row.status} /></td>
                  <td style={{ padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                      <button onClick={() => onCorrectRow(row)} style={{ padding: '0.25rem 0.5rem', background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)', color: '#818cf8', borderRadius: 4, fontSize: '0.72rem', cursor: 'pointer', fontWeight: 600 }}>
                        Correct
                      </button>
                      {row.status === 'DUPLICATE' && onKeepDuplicate && (
                        <button onClick={() => onKeepDuplicate(row)} style={{ padding: '0.25rem 0.5rem', background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', borderRadius: 4, fontSize: '0.72rem', cursor: 'pointer', fontWeight: 600 }}>
                          Keep
                        </button>
                      )}
                      {(row.status === 'ERROR' || row.status === 'DUPLICATE') && onDeleteRows && (
                        <button onClick={() => onDeleteRows([row])} title="Delete this record" style={{ padding: '0.25rem 0.4rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', borderRadius: 4, fontSize: '0.72rem', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                          <Trash2 size={12} /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                {expandedRow === rowIndex && (row.status === 'DUPLICATE' || row.errors?.length > 0) && (
                  <tr style={{ background: 'rgba(239,68,68,0.04)' }}>
                    <td colSpan={9} style={{ padding: '0.75rem 1.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                        <AlertTriangle size={15} color="#ef4444" style={{ marginTop: 2, flexShrink: 0 }} />
                        <ul style={{ margin: 0, paddingLeft: '1rem', color: '#ef4444', fontSize: '0.78rem', lineHeight: 1.7 }}>
                          {row.status === 'DUPLICATE' && <li>{row.duplicateReason || 'Duplicate Account Number found'}</li>}
                          {row.errors?.map((e, ei) => <li key={ei}>{e}</li>)}
                        </ul>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <TablePagination
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={displayed.length}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
      />
      </>
      )}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  PREVIEW TABLE — NGEN
// ═══════════════════════════════════════════════════════════════════════════
const NgenTable = ({ rows, filterErrors, onCorrectRow, onDeleteRows, onKeepDuplicate }) => {
  const [expandedRow, setExpandedRow] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [showFilters, setShowFilters] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const isValidRecord = r => (r.status === 'VALID' || r.status === 'MULTIPLE_PAYMENT') && (!r.warnings || r.warnings.length === 0);

  const allCount = rows.length;
  const validCount = rows.filter(isValidRecord).length;
  const errorCount = rows.filter(r => r.status === 'ERROR').length;
  const warningCount = rows.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
  const duplicateCount = rows.filter(r => r.status === 'DUPLICATE').length;
  const multiplePaymentCount = rows.filter(r => r.status === 'MULTIPLE_PAYMENT').length;

  const searchedRows = rows.filter(r => {
    if (!searchText || searchText.trim() === '') return true;
    const q = searchText.trim().toLowerCase();
    const acc = String(r.accountNo || '').toLowerCase();
    const name = String(r.customerName || '').toLowerCase();
    const ref = String(r.refNo || '').toLowerCase();
    return acc.includes(q) || name.includes(q) || ref.includes(q);
  });

  const displayed = searchedRows.filter(r => {
    if (activeFilter === 'ALL') {
      return filterErrors ? r.status === 'ERROR' : true;
    }
    if (activeFilter === 'VALID') return isValidRecord(r);
    if (activeFilter === 'MULTIPLE_PAYMENT') return r.status === 'MULTIPLE_PAYMENT';
    if (activeFilter === 'ERROR') return r.status === 'ERROR';
    if (activeFilter === 'WARNING') return r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR');
    if (activeFilter === 'DUPLICATE') return r.status === 'DUPLICATE';
    return true;
  });

  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchText, activeFilter, filterErrors]);

  const pagedRows = React.useMemo(() => {
    if (pageSize === 'ALL') return displayed;
    const start = (currentPage - 1) * pageSize;
    return displayed.slice(start, start + pageSize);
  }, [displayed, currentPage, pageSize]);

  const errorOrDuplicateRows = displayed.filter(r => r.status === 'ERROR' || r.status === 'DUPLICATE');
  const isAllSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.every(r => selectedKeys.has(r.rowNum || r.accountNo));
  const isSomeSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.some(r => selectedKeys.has(r.rowNum || r.accountNo)) && !isAllSelected;

  const renderCell = (val, prefix = '') => {
    if (val === undefined || val === null || String(val).trim() === '') {
      return <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>;
    }
    return prefix ? `${prefix}${val}` : String(val);
  };

  React.useEffect(() => {
    setSelectedKeys(prev => {
      const next = new Set();
      const currentValidKeys = new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo));
      prev.forEach(k => {
        if (currentValidKeys.has(k)) next.add(k);
      });
      return next;
    });
  }, [rows, activeFilter, filterErrors, searchText]);

  function renderFilterTabs() {
    return (
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {[
          { key: 'ALL', label: 'All Records', count: allCount, color: '#475569' },
          { key: 'VALID', label: 'Valid Records', count: validCount, color: '#10b981' },
          { key: 'MULTIPLE_PAYMENT', label: 'Multiple Payments', count: multiplePaymentCount, color: '#818cf8' },
          { key: 'ERROR', label: 'Errors', count: errorCount, color: '#ef4444' },
          { key: 'WARNING', label: 'Warnings', count: warningCount, color: '#f59e0b' },
          { key: 'DUPLICATE', label: 'Duplicate Records', count: duplicateCount, color: '#ec4899' },
        ].map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveFilter(tab.key)}
            style={{
              padding: '0.45rem 0.9rem',
              borderRadius: 8,
              background: activeFilter === tab.key ? '#EFF6FF' : '#FFFFFF',
              border: `1px solid ${activeFilter === tab.key ? '#BFDBFE' : 'var(--border)'}`,
              color: activeFilter === tab.key ? '#1D4ED8' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.78rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              transition: 'all 0.2s ease'
            }}
          >
            <span>{tab.label}</span>
            <span style={{
              background: activeFilter === tab.key ? '#FFFFFF' : '#F1F5F9',
              color: activeFilter === tab.key ? '#334155' : tab.color,
              padding: '0.05rem 0.35rem',
              borderRadius: 20,
              fontSize: '0.68rem',
              fontWeight: 700
            }}>{tab.count}</span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div>
      <SearchBar
        value={searchText}
        onChange={setSearchText}
        count={searchedRows.length}
        totalCount={rows.length}
        onToggleFilters={() => setShowFilters(!showFilters)}
        showFilters={showFilters}
      />
      {showFilters && renderFilterTabs()}
      {!displayed.length ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
          <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
          <div style={{ fontWeight: 600 }}>No visible records found.</div>
        </div>
      ) : (
        <>

      {selectedKeys.size > 0 && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.2)',
          borderRadius: 10,
          padding: '0.75rem 1.25rem',
          marginBottom: '1rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          animation: 'fadeIn 0.2s ease'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171', fontSize: '0.85rem', fontWeight: 600 }}>
            <Trash2 size={16} />
            Selected {selectedKeys.size} record {selectedKeys.size === 1 ? 'record' : 'records'} for deletion
          </div>
          <button
            onClick={() => {
              const rowsToDelete = displayed.filter(r => selectedKeys.has(r.rowNum || r.accountNo));
              onDeleteRows(rowsToDelete);
            }}
            style={{
              background: '#ef4444',
              border: 'none',
              color: 'white',
              borderRadius: 8,
              padding: '0.45rem 1.1rem',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: '0 4px 12px rgba(239, 68, 68, 0.25)'
            }}
          >
            Delete Selected ({selectedKeys.size})
          </button>
        </div>
      )}

      <div style={{ overflowX: 'auto', borderRadius: 10, border: '1px solid var(--border-color)', maxWidth: '100%' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
              <th style={{ width: '40px', padding: '0.65rem 0.85rem', textAlign: 'center' }}>
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  ref={el => {
                    if (el) el.indeterminate = isSomeSelected;
                  }}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedKeys(new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo)));
                    } else {
                      setSelectedKeys(new Set());
                    }
                  }}
                  style={{ cursor: 'pointer', width: 14, height: 14 }}
                />
              </th>
              {[
                'Row', 'Account No', 'Net Type',
                'kWh Import', 'kWh Export', 'kWh Unit Sales', 'Unit Rate',
                'Retention Money', 'Bill Outstanding Set Off', 'kWh Unit Sales Amount', 'Payment Settled',
                'Outstanding Balance',
                'Status', 'Actions'
              ].map(h => (
                <th key={h} style={{ padding: '0.65rem 0.85rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((row, i) => {
              const rowIndex = (currentPage - 1) * (pageSize === 'ALL' ? 0 : pageSize) + i;
              return (
                <React.Fragment key={rowIndex}>
                  <tr
                    onClick={() => setExpandedRow(expandedRow === rowIndex ? null : rowIndex)}
                    style={{ borderBottom: '1px solid #E2E8F0', cursor: 'pointer', background: expandedRow === rowIndex ? '#EFF6FF' : rowIndex % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}
                  >
                    <td style={{ textAlign: 'center', padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                      {(row.status === 'ERROR' || row.status === 'DUPLICATE') ? (
                        <input
                          type="checkbox"
                          checked={selectedKeys.has(row.rowNum || row.accountNo)}
                          onChange={(e) => {
                            const key = row.rowNum || row.accountNo;
                            setSelectedKeys(prev => {
                              const copy = new Set(prev);
                              if (e.target.checked) {
                                copy.add(key);
                              } else {
                                copy.delete(key);
                              }
                              return copy;
                            });
                          }}
                          style={{ cursor: 'pointer', width: 14, height: 14 }}
                        />
                      ) : null}
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem', color: '#64748B' }}>{row.rowNum}</td>
                    <td style={{
                      padding: '0.6rem 0.85rem',
                      fontFamily: 'monospace',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      background: isAccountInvalid(row.accountNo) ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                      color: isAccountInvalid(row.accountNo) ? '#f87171' : 'inherit'
                    }}>
                      {renderCell(row.accountNo)}
                      {isAccountInvalid(row.accountNo) && <span style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 4px', borderRadius: 3, background: '#ef4444', color: 'white', fontWeight: 600 }}>Invalid</span>}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.ngenNetType)}</td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>{row.kwhImport ?? '—'}</td>
                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>{row.kwhExport ?? '—'}</td>
                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>{row.kwhUnitSales ?? '—'}</td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {(row.ngenUnitRate != null && row.ngenUnitRate > 0) ? `LKR ${Number(row.ngenUnitRate).toFixed(2)}` : ((row.unitRate != null && row.unitRate > 0) ? `LKR ${Number(row.unitRate).toFixed(2)}` : '—')}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {row.retentionMoney != null ? `LKR ${row.retentionMoney.toLocaleString()}` : '—'}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', color: '#ef4444', whiteSpace: 'nowrap' }}>
                      {row.billSetOff != null ? `LKR ${row.billSetOff.toLocaleString()}` : '—'}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {row.kwhSalesAmount != null ? `LKR ${row.kwhSalesAmount.toLocaleString()}` : '—'}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {row.paymentSettled != null ? `LKR ${row.paymentSettled.toLocaleString()}` : '—'}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {row.outstandingBalance != null ? `LKR ${row.outstandingBalance.toLocaleString()}` : '—'}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem' }}><StatusBadge status={row.status} /></td>
                    <td style={{ padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: '0.35rem' }}>
                        {onCorrectRow && <button onClick={() => onCorrectRow(row)} style={{ padding: '0.22rem 0.5rem', background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)', color: '#818cf8', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600 }}>Edit</button>}
                        {row.status === 'DUPLICATE' && onKeepDuplicate && (
                          <button onClick={() => onKeepDuplicate(row)} style={{ padding: '0.22rem 0.5rem', background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600 }}>
                            Keep
                          </button>
                        )}
                        {(row.status === 'ERROR' || row.status === 'DUPLICATE') && onDeleteRows && (
                          <button onClick={() => onDeleteRows([row])} title="Delete this record" style={{ padding: '0.22rem 0.4rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                            <Trash2 size={12} /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandedRow === rowIndex && (row.status === 'DUPLICATE' || row.status === 'MULTIPLE_PAYMENT' || row.errors?.length > 0 || row.warnings?.length > 0) && (
                    <tr style={{ background: '#F8FAFC' }}>
                      <td colSpan={17} style={{ padding: '1rem 1.5rem' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.78rem', color: '#475569' }}>
                          {row.status === 'DUPLICATE' && (
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <AlertTriangle size={13} color="#ec4899" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#ec4899', fontSize: '0.76rem' }}>{row.duplicateReason || 'Duplicate Record: identical transaction repeated in NGEN file'}</span>
                            </div>
                          )}
                          {row.status === 'MULTIPLE_PAYMENT' && (
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <Info size={13} color="#818cf8" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#818cf8', fontSize: '0.76rem' }}>{row.multiplePaymentReason || 'Multiple Payment: Customer has additional valid payment record in NGEN file'}</span>
                            </div>
                          )}
                          {row.errors?.length > 0 && (
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <XCircle size={13} color="#ef4444" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#ef4444', fontSize: '0.76rem' }}>{row.errors.join(' · ')}</span>
                            </div>
                          )}
                          {row.warnings?.length > 0 && (
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <AlertTriangle size={13} color="#f59e0b" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#f59e0b', fontSize: '0.73rem' }}>{row.warnings.join(' · ')}</span>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <TablePagination
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={displayed.length}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
      />
      </>
      )}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  STAT CARD
// ═══════════════════════════════════════════════════════════════════════════

const NpayTable = ({ rows, filterErrors, onCorrectRow, onDeleteRows, onKeepDuplicate }) => {
  const [expandedRow, setExpandedRow] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [showFilters, setShowFilters] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const isValidRecord = r => (r.status === 'VALID' || r.status === 'MULTIPLE_PAYMENT') && (!r.warnings || r.warnings.length === 0);

  const allCount = rows.length;
  const validCount = rows.filter(isValidRecord).length;
  const errorCount = rows.filter(r => r.status === 'ERROR').length;
  const warningCount = rows.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
  const duplicateCount = rows.filter(r => r.status === 'DUPLICATE').length;
  const multiplePaymentCount = rows.filter(r => r.status === 'MULTIPLE_PAYMENT').length;

  const searchedRows = rows.filter(r => {
    if (!searchText || searchText.trim() === '') return true;
    const q = searchText.trim().toLowerCase();
    const acc = String(r.accountNo || '').toLowerCase();
    const name = String(r.customerName || '').toLowerCase();
    const ref = String(r.refNo || '').toLowerCase();
    return acc.includes(q) || name.includes(q) || ref.includes(q);
  });

  const displayed = searchedRows.filter(r => {
    if (activeFilter === 'ALL') {
      return filterErrors ? r.status === 'ERROR' : true;
    }
    if (activeFilter === 'VALID') return isValidRecord(r);
    if (activeFilter === 'MULTIPLE_PAYMENT') return r.status === 'MULTIPLE_PAYMENT';
    if (activeFilter === 'ERROR') return r.status === 'ERROR';
    if (activeFilter === 'WARNING') return r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR');
    if (activeFilter === 'DUPLICATE') return r.status === 'DUPLICATE';
    return true;
  });

  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchText, activeFilter, filterErrors]);

  const pagedRows = React.useMemo(() => {
    if (pageSize === 'ALL') return displayed;
    const start = (currentPage - 1) * pageSize;
    return displayed.slice(start, start + pageSize);
  }, [displayed, currentPage, pageSize]);

  const errorOrDuplicateRows = displayed.filter(r => r.status === 'ERROR' || r.status === 'DUPLICATE');
  const isAllSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.every(r => selectedKeys.has(r.rowNum || r.accountNo));
  const isSomeSelected = errorOrDuplicateRows.length > 0 && errorOrDuplicateRows.some(r => selectedKeys.has(r.rowNum || r.accountNo)) && !isAllSelected;

  const renderCell = (val, prefix = '') => {
    if (val === undefined || val === null || String(val).trim() === '') {
      return <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>;
    }
    return prefix ? `${prefix}${val}` : String(val);
  };

  React.useEffect(() => {
    setSelectedKeys(prev => {
      const next = new Set();
      const currentValidKeys = new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo));
      prev.forEach(k => {
        if (currentValidKeys.has(k)) next.add(k);
      });
      return next;
    });
  }, [rows, activeFilter, filterErrors, searchText]);

  function renderFilterTabs() {
    return (
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {[
          { key: 'ALL', label: 'All Records', count: allCount, color: '#475569' },
          { key: 'VALID', label: 'Valid Records', count: validCount, color: '#10b981' },
          { key: 'MULTIPLE_PAYMENT', label: 'Multiple Payments', count: multiplePaymentCount, color: '#818cf8' },
          { key: 'ERROR', label: 'Errors', count: errorCount, color: '#ef4444' },
          { key: 'WARNING', label: 'Warnings', count: warningCount, color: '#f59e0b' },
          { key: 'DUPLICATE', label: 'Duplicate Records', count: duplicateCount, color: '#ec4899' },
        ].map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveFilter(tab.key)}
            style={{
              padding: '0.45rem 0.9rem',
              borderRadius: 8,
              background: activeFilter === tab.key ? '#EFF6FF' : '#FFFFFF',
              border: `1px solid ${activeFilter === tab.key ? '#BFDBFE' : 'var(--border)'}`,
              color: activeFilter === tab.key ? '#1D4ED8' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.78rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              transition: 'all 0.2s ease'
            }}
          >
            <span>{tab.label}</span>
            <span style={{
              background: activeFilter === tab.key ? '#FFFFFF' : '#F1F5F9',
              color: activeFilter === tab.key ? '#334155' : tab.color,
              padding: '0.05rem 0.35rem',
              borderRadius: 20,
              fontSize: '0.68rem',
              fontWeight: 700
            }}>{tab.count}</span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div>
      <SearchBar
        value={searchText}
        onChange={setSearchText}
        count={searchedRows.length}
        totalCount={rows.length}
        onToggleFilters={() => setShowFilters(!showFilters)}
        showFilters={showFilters}
      />
      {showFilters && renderFilterTabs()}
      {!displayed.length ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
          <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
          <div style={{ fontWeight: 600 }}>No visible records found.</div>
        </div>
      ) : (
        <>

      {selectedKeys.size > 0 && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.2)',
          borderRadius: 10,
          padding: '0.75rem 1.25rem',
          marginBottom: '1rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          animation: 'fadeIn 0.2s ease'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171', fontSize: '0.85rem', fontWeight: 600 }}>
            <Trash2 size={16} />
            Selected {selectedKeys.size} record {selectedKeys.size === 1 ? 'record' : 'records'} for deletion
          </div>
          <button
            onClick={() => {
              const rowsToDelete = displayed.filter(r => selectedKeys.has(r.rowNum || r.accountNo));
              onDeleteRows(rowsToDelete);
            }}
            style={{
              background: '#ef4444',
              border: 'none',
              color: 'white',
              borderRadius: 8,
              padding: '0.45rem 1.1rem',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: '0 4px 12px rgba(239, 68, 68, 0.25)'
            }}
          >
            Delete Selected ({selectedKeys.size})
          </button>
        </div>
      )}

      <div style={{ overflowX: 'auto', borderRadius: 10, border: '1px solid var(--border-color)', maxWidth: '100%' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
              <th style={{ width: '40px', padding: '0.65rem 0.85rem', textAlign: 'center' }}>
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  ref={el => { if (el) el.indeterminate = isSomeSelected; }}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedKeys(new Set(errorOrDuplicateRows.map(r => r.rowNum || r.accountNo)));
                    } else {
                      setSelectedKeys(new Set());
                    }
                  }}
                  style={{ cursor: 'pointer', width: 14, height: 14 }}
                />
              </th>
              {[
                'Row', 'Account No', 'Net Type', 'Name',
                'Energy Purchase', 'Bill Set Off',
                'Retention Money', 'Payment', 'Status', 'Actions'
              ].map(h => (
                <th key={h} style={{ padding: '0.65rem 0.85rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((row, i) => {
              const rowIndex = (currentPage - 1) * (pageSize === 'ALL' ? 0 : pageSize) + i;
              const accInvalid = isAccountInvalid(row.accountNo);
              const accEmpty = isAccountEmpty(row.accountNo);

              return (
                <React.Fragment key={rowIndex}>
                  <tr
                    onClick={() => setExpandedRow(expandedRow === rowIndex ? null : rowIndex)}
                    style={{ borderBottom: '1px solid #E2E8F0', cursor: 'pointer', background: expandedRow === rowIndex ? '#EFF6FF' : rowIndex % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}
                  >
                    <td style={{ textAlign: 'center', padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                      {(row.status === 'ERROR' || row.status === 'DUPLICATE') ? (
                        <input
                          type="checkbox"
                          checked={selectedKeys.has(row.rowNum || row.accountNo)}
                          onChange={(e) => {
                            const key = row.rowNum || row.accountNo;
                            setSelectedKeys(prev => {
                              const copy = new Set(prev);
                              if (e.target.checked) copy.add(key);
                              else copy.delete(key);
                              return copy;
                            });
                          }}
                          style={{ cursor: 'pointer', width: 14, height: 14 }}
                        />
                      ) : null}
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem', color: '#64748B' }}>{row.rowNum}</td>

                    <td style={{
                      padding: '0.6rem 0.85rem',
                      fontFamily: 'monospace',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      background: accEmpty || accInvalid ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                      color: accEmpty || accInvalid ? '#f87171' : 'inherit'
                    }}>
                      {accEmpty ? (
                        <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>
                      ) : (
                        row.accountNo
                      )}
                      {accEmpty && <span style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 4px', borderRadius: 3, background: '#ef4444', color: 'white', fontWeight: 600 }}>Empty</span>}
                      {!accEmpty && accInvalid && <span style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 4px', borderRadius: 3, background: '#ef4444', color: 'white', fontWeight: 600 }}>Invalid</span>}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.npayNetType)}</td>
                    <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap' }}>{renderCell(row.npayName)}</td>

                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>
                      {row.energyPurchase != null ? `LKR ${Number(row.energyPurchase).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>
                      {row.billSetOff != null ? `LKR ${Number(row.billSetOff).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace' }}>
                      {row.retentionMoney != null ? `LKR ${Number(row.retentionMoney).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', fontWeight: 700, color: '#6366f1' }}>
                      {row.payment != null ? `LKR ${Number(row.payment).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                    </td>

                    <td style={{ padding: '0.6rem 0.85rem' }}><StatusBadge status={row.status} /></td>
                    <td style={{ padding: '0.6rem 0.85rem' }} onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: '0.35rem' }}>
                        {onCorrectRow && <button onClick={() => onCorrectRow(row)} style={{ padding: '0.22rem 0.5rem', background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)', color: '#818cf8', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600 }}>Edit</button>}
                        {row.status === 'DUPLICATE' && onKeepDuplicate && (
                          <button onClick={() => onKeepDuplicate(row)} style={{ padding: '0.22rem 0.5rem', background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600 }}>
                            Keep
                          </button>
                        )}
                        {(row.status === 'ERROR' || row.status === 'DUPLICATE') && onDeleteRows && (
                          <button onClick={() => onDeleteRows([row])} title="Delete this record" style={{ padding: '0.22rem 0.4rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                            <Trash2 size={12} /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandedRow === rowIndex && (row.status === 'DUPLICATE' || row.status === 'MULTIPLE_PAYMENT' || row.errors?.length > 0 || row.warnings?.length > 0) && (
                    <tr style={{ background: '#F8FAFC' }}>
                      <td colSpan={11} style={{ padding: '1rem 1.5rem' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          {row.status === 'DUPLICATE' && (
                            <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <AlertTriangle size={13} color="#ec4899" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#ec4899', fontSize: '0.76rem' }}>{row.duplicateReason || 'Duplicate Record: identical transaction repeated in NPAY file'}</span>
                            </div>
                          )}
                          {row.status === 'MULTIPLE_PAYMENT' && (
                            <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <Info size={13} color="#818cf8" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#818cf8', fontSize: '0.76rem' }}>{row.multiplePaymentReason || 'Multiple Payment: Customer has additional valid payment record in NPAY file'}</span>
                            </div>
                          )}
                          {row.errors?.length > 0 && (
                            <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <XCircle size={13} color="#ef4444" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#ef4444', fontSize: '0.76rem' }}>{row.errors.join(' · ')}</span>
                            </div>
                          )}
                          {row.warnings?.length > 0 && (
                            <div style={{ marginTop: '0.4rem', display: 'flex', alignItems: 'flex-start', gap: '0.4rem' }}>
                              <AlertTriangle size={13} color="#f59e0b" style={{ marginTop: 2, flexShrink: 0 }} />
                              <span style={{ color: '#f59e0b', fontSize: '0.73rem' }}>{row.warnings.join(' · ')}</span>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <TablePagination
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={displayed.length}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
      />
      </>
      )}
    </div>
  );
};



// ═══════════════════════════════════════════════════════════════════════════
//  SESSION BADGE (top of page when session is active)
// ═══════════════════════════════════════════════════════════════════════════
const SessionBanner = ({ session, onDiscard }) => (
  <div style={{
    background: '#EFF6FF', border: '1px solid #BFDBFE',
    borderRadius: 12, padding: '1rem 1.5rem', marginBottom: '1.5rem',
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap'
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
      <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#DBEAFE', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Layers size={18} color="#2563EB" />
      </div>
      <div>
        <div style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.92rem' }}>Active Import Session</div>
        <div style={{ fontSize: '0.75rem', color: '#475569' }}>
          {session.ngenCount || session.npayCount
            ? `${session.ngenCount || session.npayCount} accepted billing records (${session.masterCustomerCount || 0} master customer profiles)`
            : `${session.masterCustomerCount || 0} master customer profiles`} · Stage: <strong style={{ color: '#1D4ED8' }}>
            {session.stage === 'MASTER_APPROVED' ? 'Awaiting CEB Assist' : session.stage === 'CEB_APPROVED' ? 'Awaiting NGEN' : session.stage}
          </strong>
        </div>
      </div>
    </div>
    <button onClick={onDiscard} style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 8, padding: '0.4rem 1rem', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>
      Discard &amp; Start Over
    </button>
  </div>
);

// ═══════════════════════════════════════════════════════════════════════════
//  MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════
const UploadPage = () => {
  const { authFetch, user } = useAuth();
  const { showToast, showConfirm } = useToast();

  // ── Billing Month + Division context ──────────────────────────────────
  // Arrives via /upload?month=...&division=... from the Customer Directory division cards.
  // Bound to the import session at Step 1 approval so the final dataset is saved only to
  // that Month + Division slot; restored from the active session after a page refresh.
  const location = useLocation();
  const navigate = useNavigate();
  const [billingContext, setBillingContext] = useState(() => {
    const p = new URLSearchParams(location.search);
    return { month: p.get('month') || '', division: p.get('division') || '' };
  });
  // ── Wizard state ──────────────────────────────────────────────────────
  const [activeView, setActiveView] = useState('wizard'); // 'wizard' | 'history'
  const [wizardStep, setWizardStep] = useState(1); // 1, 2, 3, 4, 5, 6

  // ── Step 5 & 6 state ────────────────────────────────────────────
  const [mainDataset, setMainDataset] = useState(null); // { rows, totalRecords, errorCount, warningCount, validCount }
  const [mainDatasetLoading, setMainDatasetLoading] = useState(false);
  const [masterComparison, setMasterComparison] = useState(null); // { rows, matchedCount, mismatchCount, notFoundCount }
  const [masterComparisonLoading, setMasterComparisonLoading] = useState(false);
  const [mainCorrections, setMainCorrections] = useState({});
  // ── Post-Step-6: Monthly Customer Directory archive dialog ──
  const [showDirectoryNaming, setShowDirectoryNaming] = useState(false);
  const [directoryName, setDirectoryName] = useState('');
  const [directoryBillingMonth, setDirectoryBillingMonth] = useState('');
  const [savingDirectory, setSavingDirectory] = useState(false);
  const [saveProgressStage, setSaveProgressStage] = useState('Saving & Finalizing...');
  const [mainExpandedRow, setMainExpandedRow] = useState(null);
  const [comparisonExpandedRow, setComparisonExpandedRow] = useState(null);
  const [editingMainRow, setEditingMainRow] = useState(null);
  const [editingMainFields, setEditingMainFields] = useState({});
  const [mainRevalidating, setMainRevalidating] = useState(false);

  // ── Session state ─────────────────────────────────────────────────────
  const [session, setSession] = useState(null); // { sessionId, stage, masterCustomerCount, cebAssistCount, ngenCount, npayCount }
  const [sessionLoading, setSessionLoading] = useState(true);

  // ── Step state (per step) ─────────────────────────────────────────────
  const [stepData, setStepData] = useState({
    1: { file: null, preview: null, rowCorrections: {}, deletedRows: [] },
    2: { file: null, preview: null, rowCorrections: {}, deletedRows: [] },
    3: { file: null, preview: null, rowCorrections: {}, deletedRows: [] },
    4: { file: null, preview: null, rowCorrections: {}, deletedRows: [] }
  });

  const file = stepData[wizardStep]?.file || null;
  const preview = stepData[wizardStep]?.preview || null;
  const rowCorrections = stepData[wizardStep]?.rowCorrections || {};
  const deletedRows = stepData[wizardStep]?.deletedRows || [];

  const setFile = (val) => {
    setStepData(prev => {
      const current = prev[wizardStep]?.file || null;
      const nextVal = typeof val === 'function' ? val(current) : val;
      return { ...prev, [wizardStep]: { ...prev[wizardStep], file: nextVal } };
    });
  };

  const setPreview = (val) => {
    setStepData(prev => {
      const current = prev[wizardStep]?.preview || null;
      const nextVal = typeof val === 'function' ? val(current) : val;
      return { ...prev, [wizardStep]: { ...prev[wizardStep], preview: nextVal } };
    });
  };

  const setRowCorrections = (val) => {
    setStepData(prev => {
      const current = prev[wizardStep]?.rowCorrections || {};
      const nextVal = typeof val === 'function' ? val(current) : val;
      return { ...prev, [wizardStep]: { ...prev[wizardStep], rowCorrections: nextVal } };
    });
  };

  const setDeletedRows = (val) => {
    setStepData(prev => {
      const current = prev[wizardStep]?.deletedRows || [];
      const nextVal = typeof val === 'function' ? val(current) : val;
      return { ...prev, [wizardStep]: { ...prev[wizardStep], deletedRows: nextVal } };
    });
  };

  const isolateInvalidAccountRows = (data) => {
    if (!data || !data.rows) return data;

    const rawRows = data.rows;
    const validRows = [];
    const autoRejected = [];

    rawRows.forEach(row => {
      if (isAccountEmpty(row.accountNo)) {
        // Empty / blank Account No
        autoRejected.push({
          rowNum: row.rowNum,
          accountNo: '',
          customerName: row.customerName || '—',
          errors: ["Account Number is required – Account Number cannot be empty."],
          status: "ERROR",
          deletedAt: new Date().toISOString(),
          deletedBy: "System (Auto-Rejected)",
          wizardStep,
          stepLabel: wizardStep === 1 ? 'Master Data' : wizardStep === 2 ? 'CEB Assist' : wizardStep === 3 ? 'NGEN' : 'NPAY',
          isAutoRejected: true,
          rowData: { ...row }
        });
      } else if (isAccountInvalid(row.accountNo)) {
        // Non-empty but non-numeric / wrong-length Account No
        autoRejected.push({
          rowNum: row.rowNum,
          accountNo: row.accountNo || '—',
          customerName: row.customerName || '—',
          errors: ["Invalid Account Number – Only numeric values are allowed."],
          status: "ERROR",
          deletedAt: new Date().toISOString(),
          deletedBy: "System (Auto-Rejected)",
          wizardStep,
          stepLabel: wizardStep === 1 ? 'Master Data' : wizardStep === 2 ? 'CEB Assist' : wizardStep === 3 ? 'NGEN' : 'NPAY',
          isAutoRejected: true,
          rowData: { ...row }
        });
      } else {
        validRows.push(row);
      }
    });

    if (autoRejected.length > 0) {
      setDeletedRows(prev => {
        const existingRowNums = new Set(prev.map(p => p.rowNum));
        const filteredAutoRejected = autoRejected.filter(r => !existingRowNums.has(r.rowNum));
        return [...prev, ...filteredAutoRejected];
      });

      setRowCorrections(prev => {
        const copy = { ...prev };
        autoRejected.forEach(row => {
          const key = row.rowNum || row.accountNo;
          copy[key] = { deleted: true };
        });
        return copy;
      });

      const totalRows = validRows.length;
      const errorCount = validRows.filter(r => r.status === 'ERROR').length;
      const warningCount = validRows.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
      const matchedCount = validRows.filter(r => r.customerExists).length;
      const unmatchedCount = validRows.filter(r => !r.customerExists).length;

      return {
        ...data,
        rows: validRows,
        totalRows,
        errorCount,
        warningCount: warningCount || 0,
        matchedCount: matchedCount || 0,
        unmatchedCount: unmatchedCount || 0
      };
    }

    return data;
  };

  const [uploading, setUploading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [filterErrors, setFilterErrors] = useState(false);
  const [mainDatasetFilter, setMainDatasetFilter] = useState('ALL');
  const [mainSearchText, setMainSearchText] = useState('');
  const [showMainFilters, setShowMainFilters] = useState(true);
  const [mainPage, setMainPage] = useState(1);
  const [mainPageSize, setMainPageSize] = useState(50);

  const [masterComparisonFilter, setMasterComparisonFilter] = useState('ALL');
  const [comparisonSearchText, setComparisonSearchText] = useState('');
  const [showComparisonFilters, setShowComparisonFilters] = useState(true);
  const [comparisonPage, setComparisonPage] = useState(1);
  const [comparisonPageSize, setComparisonPageSize] = useState(50);

  useEffect(() => {
    setMainPage(1);
  }, [mainSearchText, mainDatasetFilter]);

  useEffect(() => {
    setComparisonPage(1);
  }, [comparisonSearchText, masterComparisonFilter]);
  // ── Step 6: Name Mismatch review workflow ──
  const [nameMismatchSelected, setNameMismatchSelected] = useState([]); // Account Nos selected for bulk approval
  const [nameApproving, setNameApproving] = useState(false);
  // ── Step 6: Unit Rate Mismatch review workflow ──
  const [unitRateMismatchSelected, setUnitRateMismatchSelected] = useState([]); // Account Nos selected for bulk approval
  const [unitRateApproving, setUnitRateApproving] = useState(false);
  // ── Step 6: Net Type Mismatch review workflow ──
  const [netTypeMismatchSelected, setNetTypeMismatchSelected] = useState([]); // Account Nos selected for bulk approval
  const [netTypeApproving, setNetTypeApproving] = useState(false);
  // ── Step 6: inline edit of a single mismatched field (name / unitRate / netType) ──
  const [editingMismatch, setEditingMismatch] = useState(null); // { field, accountNo } currently being edited
  const [editMismatchValue, setEditMismatchValue] = useState('');
  const [editMasterRateValue, setEditMasterRateValue] = useState('');
  const [editMainRateValue, setEditMainRateValue] = useState('');
  const [editMasterNameValue, setEditMasterNameValue] = useState('');
  const [editUploadedNameValue, setEditUploadedNameValue] = useState('');
  const [editMasterNetTypeValue, setEditMasterNetTypeValue] = useState('');
  const [editMainNetTypeValue, setEditMainNetTypeValue] = useState('');
  const [editMasterActive, setEditMasterActive] = useState(false);
  const [editUploadedActive, setEditUploadedActive] = useState(false);
  const [editMismatchSaving, setEditMismatchSaving] = useState(false);
  // ── Step 6: Agreement Expiry Review workflow (additional review section only) ──
  const [agreementExpiryFilter, setAgreementExpiryFilter] = useState('EXPIRED'); // EXPIRED | ALL | EXPIRING_SOON | ACTIVE
  const [agreementExpirySort, setAgreementExpirySort] = useState({ key: 'expiryDate', dir: 'asc' });
  const [agreementExpirySelected, setAgreementExpirySelected] = useState([]); // Account Nos selected for bulk actions
  const [agreementApproved, setAgreementApproved] = useState({}); // accountNo -> { approvedBy, approvedAt }
  const [agreementRateAudit, setAgreementRateAudit] = useState([]); // Unit Rate edit audit log (old/new/by/time)
  const [showAgreementAudit, setShowAgreementAudit] = useState(false);
  const [editingAgreementRate, setEditingAgreementRate] = useState(null); // Account No being edited inline
  const [agreementRateValue, setAgreementRateValue] = useState('');
  const [agreementRateSaving, setAgreementRateSaving] = useState(false);
  const [bulkRateEditOpen, setBulkRateEditOpen] = useState(false);
  const [bulkRateValue, setBulkRateValue] = useState('');

  const reevaluateDuplicates = (rows, stepName) => {
    const groups = {};
    rows.forEach((row) => {
      const cleanErrors = (row.errors || []).filter(e => !e.toLowerCase().includes("duplicate"));
      row.errors = cleanErrors;
      if (row.status === 'DUPLICATE' || row.status === 'MULTIPLE_PAYMENT') {
        row.status = cleanErrors.length > 0 ? 'ERROR' : 'VALID';
      }
      delete row.duplicateReason;
      delete row.multiplePaymentReason;
      delete row.isMultiplePayment;
      delete row.isOriginalDuplicate;
      delete row.originalRowNum;

      const acc = String(row.accountNo || '').trim();
      if (/^\d{10}$/.test(acc) && !row.keepDuplicate) {
        if (!groups[acc]) groups[acc] = [];
        groups[acc].push(row);
      }
    });

    if (stepName === 'NGEN' || stepName === 'NPAY') {
      const isSameTx = (r1, r2) => {
        const numEq = (v1, v2) => {
          const n1 = v1 != null ? Number(v1) : 0;
          const n2 = v2 != null ? Number(v2) : 0;
          return Math.abs(n1 - n2) < 0.001;
        };
        if (stepName === 'NGEN') {
          return numEq(r1.kwhImport, r2.kwhImport) &&
                 numEq(r1.kwhExport, r2.kwhExport) &&
                 numEq(r1.kwhUnitSales ?? r1.kwhSales, r2.kwhUnitSales ?? r2.kwhSales) &&
                 numEq(r1.ngenUnitRate, r2.ngenUnitRate) &&
                 numEq(r1.retentionMoney, r2.retentionMoney) &&
                 numEq(r1.billSetOff, r2.billSetOff) &&
                 numEq(r1.kwhSalesAmount ?? r1.salesAmount, r2.kwhSalesAmount ?? r2.salesAmount) &&
                 numEq(r1.paymentSettled, r2.paymentSettled) &&
                 numEq(r1.outstandingBalance, r2.outstandingBalance);
        } else {
          return numEq(r1.energyPurchase, r2.energyPurchase) &&
                 numEq(r1.billSetOff, r2.billSetOff) &&
                 numEq(r1.retentionMoney, r2.retentionMoney) &&
                 numEq(r1.payment, r2.payment);
        }
      };

      Object.keys(groups).forEach(acc => {
        const group = groups[acc];
        if (group.length > 1) {
          const clusters = [];
          group.forEach(row => {
            const matched = clusters.find(c => isSameTx(c[0], row));
            if (matched) {
              matched.push(row);
            } else {
              clusters.push([row]);
            }
          });

          // Genuinely identical payment records (repeated transaction)
          clusters.forEach(cluster => {
            if (cluster.length > 1) {
              const firstRowNum = cluster[0].rowNum;
              cluster.forEach((row, i) => {
                row.status = 'DUPLICATE';
                row.isOriginalDuplicate = i === 0;
                row.originalRowNum = firstRowNum;
                row.duplicateReason = `Duplicate Record: identical payment transaction repeated in ${stepName} file (Row #${firstRowNum})`;
              });
            }
          });

          // Distinct payment obligations under the same customer account
          clusters.forEach(cluster => {
            if (cluster.length === 1) {
              const row = cluster[0];
              const otherRows = group.filter(other => other !== row);
              const otherRowNums = otherRows.map(other => `#${other.rowNum}`).join(', ');
              if (row.status !== 'ERROR') {
                row.status = 'MULTIPLE_PAYMENT';
              }
              row.isMultiplePayment = true;
              row.multiplePaymentReason = `Multiple Payment: Customer has additional valid payment record in ${stepName} file (Row ${otherRowNums})`;
            }
          });
        }
      });

      return rows;
    }

    // Step 1 (Master Data) and Step 2 (CEB Assist) logic untouched:
    Object.keys(groups).forEach(acc => {
      const group = groups[acc];
      if (group.length > 1) {
        const firstRowNum = group[0].rowNum;
        group.forEach((row, i) => {
          row.status = 'DUPLICATE';
          row.isOriginalDuplicate = i === 0;
          row.originalRowNum = firstRowNum;
          row.duplicateReason = `Duplicate Account Number found in ${stepName} file (Row #${firstRowNum})`;
        });
      }
    });

    return rows;
  };

  const updatePreviewState = (newRows) => {
    const stepLabel = wizardStep === 1 ? 'Master Data' : wizardStep === 2 ? 'CEB Assist' : wizardStep === 3 ? 'NGEN' : 'NPAY';
    const reevaluated = reevaluateDuplicates(newRows, stepLabel);

    const totalRows = reevaluated.length;
    const errorCount = reevaluated.filter(r => r.status === 'ERROR').length;
    const duplicateCount = reevaluated.filter(r => r.status === 'DUPLICATE').length;
    const multiplePaymentCount = reevaluated.filter(r => r.status === 'MULTIPLE_PAYMENT').length;
    const warningCount = reevaluated.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
    const validCount = reevaluated.filter(r => (r.status === 'VALID' || r.status === 'MULTIPLE_PAYMENT') && (!r.warnings || r.warnings.length === 0)).length;

    setPreview(prev => ({
      ...prev,
      rows: reevaluated,
      totalRows,
      errorCount,
      duplicateCount,
      multiplePaymentCount,
      warningCount,
      validCount,
      matchedCount: validCount
    }));
  };

  const handleKeepDuplicate = (row) => {
    setPreview(prev => {
      if (!prev || !prev.rows) return prev;
      const updatedRows = prev.rows.map(r => {
        if ((r.rowNum && r.rowNum === row.rowNum) || r.accountNo === row.accountNo) {
          return {
            ...r,
            keepDuplicate: true,
            status: (r.errors && r.errors.length > 0) ? 'ERROR' : 'VALID'
          };
        }
        return r;
      });
      setTimeout(() => {
        updatePreviewState(updatedRows);
      }, 0);
      return prev;
    });
    showToast(`Account #${row.accountNo} duplicate flagged as kept.`, 'success');
  };

  // ── Upload history ────────────────────────────────────────────────────
  const [uploadHistory, setUploadHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const fileInputRef = useRef(null);

  // ── Staged review (Officer proposing changes) state ───────────────────
  const [selectedReviewBatch, setSelectedReviewBatch] = useState(null);
  const [reviewStagingRows, setReviewStagingRows] = useState([]);
  const [reviewProposals, setReviewProposals] = useState([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState(null);

  // Staging row edit proposal modal state
  const [editingStagingRow, setEditingStagingRow] = useState(null);
  const [proposeEditStagingLoading, setProposeEditStagingLoading] = useState(false);

  const WIZARD_STEPS = [
    { label: 'Master Data', icon: <User size={16} /> },
    { label: 'CEB Assist', icon: <Database size={16} /> },
    { label: 'NGEN Sheet', icon: <Zap size={16} /> },
    { label: 'NPAY Sheet', icon: <FileText size={16} /> },
    { label: 'Main Dataset', icon: <Layers size={16} /> },
    { label: 'Finalize', icon: <CheckCircle size={16} /> },
  ];

  // Stage → step mapping
  const stageToStep = (stage) => {
    if (!stage || stage === 'PENDING_MASTER') return 1;
    if (stage === 'MASTER_APPROVED') return 2;
    if (stage === 'CEB_APPROVED') return 3;
    if (stage === 'NGEN_APPROVED') return 4;
    if (stage === 'MAIN_DATASET_GENERATED') return 5;
    if (stage === 'MAIN_DATASET_APPROVED') return 6;
    if (stage === 'MASTER_COMPARISON_GENERATED') return 6;
    if (stage === 'MASTER_COMPARISON_APPROVED') return 6;
    return 1;
  };

  const resetAllStepData = () => {
    setStepData({
      1: { file: null, preview: null, rowCorrections: {}, deletedRows: [] },
      2: { file: null, preview: null, rowCorrections: {}, deletedRows: [] },
      3: { file: null, preview: null, rowCorrections: {}, deletedRows: [] },
      4: { file: null, preview: null, rowCorrections: {}, deletedRows: [] }
    });
  };

  const isStepAccessible = (stepNum) => {
    if (stepNum === 1) return true; // Step 1 is always accessible
    if (!session || !session.hasActiveSession) return false;
    const stageOrder = ['PENDING_MASTER', 'MASTER_APPROVED', 'CEB_APPROVED', 'NGEN_APPROVED', 'MAIN_DATASET_GENERATED', 'MAIN_DATASET_APPROVED', 'MASTER_COMPARISON_GENERATED', 'MASTER_COMPARISON_APPROVED', 'COMPLETED'];
    const completedUpTo = stageOrder.indexOf(session.stage);
    // Steps 2-4 accessible based on stage; Step 5 accessible after all files approved; Step 6 after main dataset approved
    if (stepNum <= 4) return completedUpTo >= stepNum - 1;
    if (stepNum === 5) return session.allFilesApproved || completedUpTo >= 4;
    if (stepNum === 6) return completedUpTo >= 5;
    return false;
  };

  const latestRejected = uploadHistory.find(h => h.status === 'REJECTED');

  // ── On mount: check active session ───────────────────────────────────
  useEffect(() => {
    fetchActiveSession();
    fetchHistory();
  }, []);

  useEffect(() => {
    setMainSearchText('');
    setComparisonSearchText('');
  }, [wizardStep]);

  const fetchActiveSession = async () => {
    try {
      setSessionLoading(true);
      const res = await authFetch('/api/officer/import/session/active');
      if (res.ok) {
        const data = await res.json();
        if (data.hasActiveSession) {
          setSession(data);
          setWizardStep(stageToStep(data.stage));
          // Restore the Month + Division this session was bound to (URL params win if present).
          setBillingContext(prev => ({
            month: prev.month || data.billingMonth || '',
            division: prev.division || data.division || '',
          }));
        } else {
          setSession(null);
        }
      }
    } catch (e) {
      console.error('Failed to fetch session:', e);
    } finally {
      setSessionLoading(false);
    }
  };

  const fetchHistory = async () => {
    try {
      setHistoryLoading(true);
      const res = await authFetch('/api/officer/billing/uploads');
      if (res.ok) {
        const data = await res.json();
        setUploadHistory(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('Failed to fetch history:', e);
    } finally {
      setHistoryLoading(false);
    }
  };

  // ── Batch Editing & Deleting states ────────────────────────────────────
  const [editingBatch, setEditingBatch] = useState(null); // UploadHistory record being renamed
  const [editBatchName, setEditBatchName] = useState('');
  const [batchDetails, setBatchDetails] = useState(null); // UploadHistory record for info modal

  // ── Row Correction Modal State ─────────────────────────────────────────
  const [correctingRow, setCorrectingRow] = useState(null);
  const [correctingFields, setCorrectingFields] = useState({});
  const [highlightedFields, setHighlightedFields] = useState(new Set());

  const getFieldErrorKeys = (errors) => {
    if (!errors || !Array.isArray(errors)) return new Set();
    const keys = new Set();
    errors.forEach(err => {
      const msg = typeof err === 'string' ? err.toLowerCase() : (err.errorMessage || err.message || '').toLowerCase();
      if (msg.includes('account no') || msg.includes('account number')) keys.add('accountNo');
      if (msg.includes('customer name') || msg.includes('name is missing')) keys.add('customerName');
      if (msg.includes('address')) keys.add('customerAddress');
      if (msg.includes('ref. no') || msg.includes('ref no')) keys.add('refNo');
      if (msg.includes('cost code')) keys.add('costCode');
      if (msg.includes('mobile')) keys.add('mobileNo');
      if (msg.includes('panel capacity') || msg.includes('capacity')) keys.add('panelCapacity');
      if (msg.includes('agreement date')) keys.add('agreementDate');
      if (msg.includes('bank code')) keys.add('bankCode');
      if (msg.includes('branch code')) keys.add('branchCode');
      if (msg.includes('bank account')) keys.add('bankAccountNo');
      if (msg.includes('solar type') || msg.includes('type (solar type)') || msg.includes('net type')) keys.add('solarType');
      if (msg.includes('unit rate')) keys.add('unitRate');
      if (msg.includes('fix/variable') || msg.includes('tariff')) keys.add('tariffType');
      if (msg.includes('billing mode') || msg.includes('l-code') || msg.includes('exp (billing mode)')) keys.add('billingMode');
    });
    return keys;
  };

  useEffect(() => {
    if (correctingRow && correctingRow.errors) {
      setHighlightedFields(getFieldErrorKeys(correctingRow.errors));
    } else {
      setHighlightedFields(new Set());
    }
  }, [correctingRow]);

  const clearFieldHighlight = (fieldKey) => {
    setHighlightedFields(prev => {
      if (!prev.has(fieldKey)) return prev;
      const next = new Set(prev);
      next.delete(fieldKey);
      return next;
    });
  };

  const getFieldInputStyle = (fieldKey, baseStyle = {}) => {
    if (!highlightedFields.has(fieldKey)) return baseStyle;
    return {
      ...baseStyle,
      border: '2px solid #ef4444',
      boxShadow: '0 0 16px rgba(239, 68, 68, 0.85)',
      animation: 'errorPulseBlink 1s infinite ease-in-out'
    };
  };

  // ── Deleted Rows Audit Log ─────────────────────────────────────────────
  const [showDeletedLog, setShowDeletedLog] = useState(false);

  const handleCorrectRow = (row, isFromDeletedLog = false) => {
    const normTariff = normalizeTariffType(row.tariffType);
    const normSolar = normalizeSolarTypeOption(row.solarType);
    const normalizedRow = {
      ...row,
      tariffType: normTariff || row.tariffType || '',
      solarType: normSolar || row.solarType || '',
      billingMode: row.billingMode || deriveLCode(normSolar || row.solarType || '', normTariff || row.tariffType || '')
    };
    setCorrectingRow({ ...normalizedRow, isFromDeletedLog });
    setCorrectingFields({ ...normalizedRow });
  };

  const handleSaveCorrection = () => {
    if (!correctingRow) return;
    const key = correctingRow.rowNum || correctingRow.accountNo;
    const updated = { ...correctingFields };

    if (correctingRow.isFromDeletedLog) {
      const acc = updated.accountNo || '';
      const newErrs = [];
      if (wizardStep === 1) {
        if (!acc.trim()) {
          newErrs.push("Account Number is required \u2013 Account Number cannot be empty.");
        } else if (!/^\d+$/.test(acc.trim())) {
          newErrs.push("Invalid Account Number \u2013 Only numeric values are allowed.");
        } else if (acc.trim().length !== 10) {
          newErrs.push("Account No must be a 10-digit numeric value");
        }
        if (!(updated.customerName || '').trim()) newErrs.push("Customer Name is missing");
        if (!(updated.customerAddress || '').trim()) newErrs.push("Address is missing");
        if (!(updated.refNo || '').trim()) newErrs.push("Ref. No. is missing");
        if (!(updated.costCode || '').trim()) newErrs.push("Cost Code is missing");
        const mobCheck = validateAndFormatMobileNo(updated.mobileNo);
        if (!mobCheck.valid) {
          newErrs.push(mobCheck.error);
        } else {
          updated.mobileNo = mobCheck.formatted;
        }
        if (updated.panelCapacity === undefined || updated.panelCapacity === null || String(updated.panelCapacity).trim() === '') {
          newErrs.push("PANEL CAPACITY is missing");
        }
        if (!(updated.agreementDate || '').trim()) newErrs.push("AGREEMENT DATE is missing");
        if (!(updated.bankCode || '').trim()) newErrs.push("Bank Code is missing");
        if (!(updated.branchCode || '').trim()) newErrs.push("Branch Code is missing");
        if (!(updated.bankAccountNo || '').trim()) newErrs.push("Bank Account No is missing");
        const allowedSolarTypes = ['Net Metering', 'Net Accounting', 'Net Plus', 'Net Plus Plus'];
        const cleanSolar = (updated.solarType || '').trim();
        const normSolar = normalizeSolarTypeOption(cleanSolar);
        if (!cleanSolar) {
          newErrs.push("TYPE (Solar Type) is missing");
        } else if (!allowedSolarTypes.includes(normSolar)) {
          newErrs.push("Invalid Solar Type selected");
        } else {
          updated.solarType = normSolar;
        }
        if (updated.unitRate === undefined || updated.unitRate === null || String(updated.unitRate).trim() === '') {
          newErrs.push("UNIT RATE is missing");
        }
        const allowedTariffTypes = ['Fix', 'Variable'];
        const cleanTariff = (updated.tariffType || '').trim();
        const normTariff = normalizeTariffType(cleanTariff);
        if (!cleanTariff) {
          newErrs.push("FIX/VARIABLE is missing");
        } else if (!allowedTariffTypes.includes(normTariff)) {
          newErrs.push("Fix/Variable must be 'Fix' or 'Variable'");
        } else {
          updated.tariffType = normTariff;
        }
        updated.billingMode = updated.billingMode || deriveLCode(updated.solarType || '', updated.tariffType || '');
        if (!(updated.billingMode || '').trim()) newErrs.push("Exp (Billing Mode) is missing");
      } else if (wizardStep === 2) {
        if (!acc.trim()) {
          newErrs.push("Account Number is required \u2013 Account Number cannot be empty.");
        } else if (!/^\d+$/.test(acc.trim())) {
          newErrs.push("Invalid Account Number \u2013 Only numeric values are allowed.");
        } else if (acc.trim().length !== 10) {
          newErrs.push("Account No must be a 10-digit numeric value");
        }
        if (!updated.prevReadingDate) newErrs.push("Previous Reading Date is missing");
        if (!updated.currReadingDate) newErrs.push("Current Reading Date is missing");
      } else if (wizardStep === 3) {
        if (!acc.trim()) {
          newErrs.push("Account Number is required \u2013 Account Number cannot be empty.");
        } else if (!/^\d+$/.test(acc.trim())) {
          newErrs.push("Invalid Account Number \u2013 Only numeric values are allowed.");
        } else if (acc.trim().length !== 10) {
          newErrs.push("Account No must be a 10-digit numeric value");
        }
        if (updated.kwhImport === undefined || updated.kwhImport === '') newErrs.push("kwhImport is missing");
        if (updated.kwhExport === undefined || updated.kwhExport === '') newErrs.push("kwhExport is missing");
      } else if (wizardStep === 4) {
        if (!acc.trim()) {
          newErrs.push("Account Number is required \u2013 Account Number cannot be empty.");
        } else if (!/^\d+$/.test(acc.trim())) {
          newErrs.push("Invalid Account Number \u2013 Only numeric values are allowed.");
        } else if (acc.trim().length !== 10) {
          newErrs.push("Account No must be a 10-digit numeric value");
        }
      }

      const errors = newErrs;
      const status = errors.length === 0 ? 'VALID' : 'ERROR';

      if (status === 'VALID') {
        setDeletedRows(prev => prev.filter(d => d.rowNum !== correctingRow.rowNum || d.accountNo !== correctingRow.accountNo));
        setRowCorrections(prev => {
          const copy = { ...prev };
          const oldKey = correctingRow.rowNum || correctingRow.accountNo;
          delete copy[oldKey];

          const restoredKey = updated.rowNum || updated.accountNo;
          copy[restoredKey] = updated;
          return copy;
        });

        setPreview(prev => {
          if (!prev) return prev;
          const rows = [...(prev.rows || [])];
          const restored = {
            ...(correctingRow.rowData || {}),
            ...updated,
            errors: [],
            status: 'VALID'
          };
          rows.push(restored);
          rows.sort((a, b) => (a.rowNum || 0) - (b.rowNum || 0));

          const totalRows = rows.length;
          const errorCount = rows.filter(r => r.status === 'ERROR').length;
          const warningCount = rows.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
          const matchedCount = rows.filter(r => r.customerExists).length;
          const unmatchedCount = rows.filter(r => !r.customerExists).length;

          return {
            ...prev,
            rows,
            totalRows,
            errorCount,
            warningCount: warningCount || 0,
            matchedCount: matchedCount || 0,
            unmatchedCount: unmatchedCount || 0
          };
        });
        showToast(`Record #${correctingRow.rowNum} corrected and restored to preview.`, 'success');
      } else {
        setDeletedRows(prev => prev.map(d => {
          const dKey = d.rowNum || d.accountNo;
          if (dKey === key) {
            return {
              ...d,
              accountNo: updated.accountNo || '—',
              customerName: updated.customerName || '—',
              errors,
              status: 'ERROR',
              deletedAt: new Date().toISOString(),
              rowData: {
                ...(d.rowData || {}),
                ...updated
              }
            };
          }
          return d;
        }));
        setRowCorrections(prev => {
          const copy = { ...prev };
          const oldKey = correctingRow.rowNum || correctingRow.accountNo;
          const newKey = updated.rowNum || updated.accountNo;
          delete copy[oldKey];
          copy[newKey] = { ...updated, deleted: true };
          return copy;
        });
        showToast(`Record #${correctingRow.rowNum} updated but is still invalid.`, 'warning');
      }
      setCorrectingRow(null);
      return;
    }

    setPreview(prev => {
      if (!prev || !prev.rows) return prev;
      const newRows = prev.rows.map(r => {
        const rKey = r.rowNum || r.accountNo;
        if (rKey === key) {
          let errors = [...(r.errors || [])];
          let status = r.status;

          if (wizardStep === 1) {
            const acc = updated.accountNo || '';
            const newErrs = [];
            if (!acc.trim()) {
              newErrs.push("Account No is missing");
            } else if (!/^\d+$/.test(acc.trim())) {
              newErrs.push("Invalid Account Number: Only numeric values are allowed.");
            } else if (acc.trim().length !== 10) {
              newErrs.push("Account No must be a 10-digit numeric value");
            }
            if (!(updated.customerName || '').trim()) {
              newErrs.push("Customer Name is missing");
            }
            if (!(updated.customerAddress || '').trim()) {
              newErrs.push("Address is missing");
            }
            if (!(updated.refNo || '').trim()) {
              newErrs.push("Ref. No. is missing");
            }
            if (!(updated.costCode || '').trim()) {
              newErrs.push("Cost Code is missing");
            }
            const mobCheck = validateAndFormatMobileNo(updated.mobileNo);
            if (!mobCheck.valid) {
              newErrs.push(mobCheck.error);
            } else {
              updated.mobileNo = mobCheck.formatted;
            }
            if (updated.panelCapacity === undefined || updated.panelCapacity === null || String(updated.panelCapacity).trim() === '') {
              newErrs.push("PANEL CAPACITY is missing");
            }
            if (!(updated.agreementDate || '').trim()) {
              newErrs.push("AGREEMENT DATE is missing");
            }
            if (!(updated.bankCode || '').trim()) {
              newErrs.push("Bank Code is missing");
            }
            if (!(updated.branchCode || '').trim()) {
              newErrs.push("Branch Code is missing");
            }
            if (!(updated.bankAccountNo || '').trim()) {
              newErrs.push("Bank Account No is missing");
            }
            const allowedSolarTypes = ['Net Metering', 'Net Accounting', 'Net Plus', 'Net Plus Plus'];
            const cleanSolar = (updated.solarType || '').trim();
            const normSolar = normalizeSolarTypeOption(cleanSolar);
            if (!cleanSolar) {
              newErrs.push("TYPE (Solar Type) is missing");
            } else if (!allowedSolarTypes.includes(normSolar)) {
              newErrs.push("Invalid Solar Type selected");
            } else {
              updated.solarType = normSolar;
            }
            if (updated.unitRate === undefined || updated.unitRate === null || String(updated.unitRate).trim() === '') {
              newErrs.push("UNIT RATE is missing");
            }
            const allowedTariffTypes = ['Fix', 'Variable'];
            const cleanTariff = (updated.tariffType || '').trim();
            const normTariff = normalizeTariffType(cleanTariff);
            if (!cleanTariff) {
              newErrs.push("FIX/VARIABLE is missing");
            } else if (!allowedTariffTypes.includes(normTariff)) {
              newErrs.push("Fix/Variable must be 'Fix' or 'Variable'");
            } else {
              updated.tariffType = normTariff;
            }
            updated.billingMode = updated.billingMode || deriveLCode(updated.solarType || '', updated.tariffType || '');
            if (!(updated.billingMode || '').trim()) {
              newErrs.push("Exp (Billing Mode) is missing");
            }
            errors = newErrs;
            status = errors.length === 0 ? 'VALID' : 'ERROR';
          } else if (wizardStep === 2) {
            const acc = updated.accountNo || '';
            const newErrs = [];
            if (!acc.trim()) {
              newErrs.push("Account No is missing");
            } else if (!/^\d+$/.test(acc.trim())) {
              newErrs.push("Invalid Account Number: Only numeric values are allowed.");
            } else if (acc.trim().length !== 10) {
              newErrs.push("Account No must be a 10-digit numeric value");
            }
            if (!updated.prevReadingDate) newErrs.push("Previous Reading Date is missing");
            if (!updated.currReadingDate) newErrs.push("Current Reading Date is missing");
            errors = newErrs;
            status = errors.length === 0 ? 'VALID' : 'ERROR';
          } else if (wizardStep === 3) {
            const acc = updated.accountNo || '';
            const newErrs = [];
            if (!acc.trim()) {
              newErrs.push("Account No is missing");
            } else if (!/^\d+$/.test(acc.trim())) {
              newErrs.push("Invalid Account Number: Only numeric values are allowed.");
            } else if (acc.trim().length !== 10) {
              newErrs.push("Account No must be a 10-digit numeric value");
            }
            if (updated.kwhImport === undefined || updated.kwhImport === '') newErrs.push("kwhImport is missing");
            if (updated.kwhExport === undefined || updated.kwhExport === '') newErrs.push("kwhExport is missing");
            errors = newErrs;
            status = errors.length === 0 ? 'VALID' : 'ERROR';
          } else if (wizardStep === 4) {
            const acc = updated.accountNo || '';
            const newErrs = [];
            if (!acc.trim()) {
              newErrs.push("Account Number is required \u2013 Account Number cannot be empty.");
            } else if (!/^\d+$/.test(acc.trim())) {
              newErrs.push("Invalid Account Number \u2013 Only numeric values are allowed.");
            } else if (acc.trim().length !== 10) {
              newErrs.push("Account No must be a 10-digit numeric value");
            }
            errors = newErrs;
            status = errors.length === 0 ? 'VALID' : 'ERROR';
          }

          return {
            ...r,
            ...updated,
            errors,
            status
          };
        }
        return r;
      });

      setTimeout(() => {
        updatePreviewState(newRows);
      }, 0);
      return {
        ...prev,
        rows: newRows
      };
    });

    setRowCorrections(prev => ({
      ...prev,
      [key]: updated
    }));

    setCorrectingRow(null);
    showToast('Row correction stored and revalidated.', 'success');
  };

  const handleRestoreRow = (deletedRow) => {
    setDeletedRows(prev => prev.filter(d => d.rowNum !== deletedRow.rowNum || d.accountNo !== deletedRow.accountNo));

    setRowCorrections(prev => {
      const copy = { ...prev };
      const key = deletedRow.rowNum || deletedRow.accountNo;
      delete copy[key];
      return copy;
    });

    setPreview(prev => {
      if (!prev) return prev;
      const rows = [...(prev.rows || [])];

      const restored = {
        ...(deletedRow.rowData || {}),
        status: deletedRow.status || 'ERROR',
        errors: deletedRow.errors || []
      };

      rows.push(restored);
      rows.sort((a, b) => (a.rowNum || 0) - (b.rowNum || 0));

      const totalRows = rows.length;
      const errorCount = rows.filter(r => r.status === 'ERROR').length;
      const warningCount = rows.filter(r => r.status === 'WARNING' || (r.warnings?.length > 0 && r.status !== 'ERROR')).length;
      const matchedCount = rows.filter(r => r.customerExists).length;
      const unmatchedCount = rows.filter(r => !r.customerExists).length;

      return {
        ...prev,
        rows,
        totalRows,
        errorCount,
        warningCount: warningCount || 0,
        matchedCount: matchedCount || 0,
        unmatchedCount: unmatchedCount || 0
      };
    });

    showToast(`Record #${deletedRow.rowNum} restored to preview.`, 'info');
  };

  const handlePermanentDeleteRow = async (row) => {
    const confirmed = await showConfirm({
      title: 'Permanently Delete Record',
      message: `Are you sure you want to permanently delete record Row #${row.rowNum}? This action cannot be undone.`,
      confirmText: 'Delete Permanently',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) return;

    setDeletedRows(prev => prev.filter(d => d.rowNum !== row.rowNum || d.accountNo !== row.accountNo));

    setRowCorrections(prev => {
      const copy = { ...prev };
      const key = row.rowNum || row.accountNo;
      copy[key] = { deleted: true };
      return copy;
    });

    showToast(`Record #${row.rowNum} permanently deleted.`, 'success');
  };

  const handleDeleteRows = async (rowsToDelete) => {
    if (!rowsToDelete || !rowsToDelete.length) return;

    const count = rowsToDelete.length;
    const isSingle = count === 1;
    const firstRow = rowsToDelete[0];
    const isDupOnly = rowsToDelete.every(r => r.status === 'DUPLICATE');
    const rowLabel = isSingle
      ? (firstRow.accountNo ? `Account No: ${firstRow.accountNo}` : `Row #${firstRow.rowNum}`)
      : `${count} records`;

    let issueType = 'record';
    if (isDupOnly) {
      issueType = isSingle ? 'duplicate record' : 'duplicate records';
    } else if (rowsToDelete.every(r => r.status === 'ERROR')) {
      issueType = isSingle ? 'error record' : 'error records';
    } else {
      issueType = isSingle ? 'record' : 'records';
    }

    const rowDetails = isSingle
      ? (firstRow.status === 'DUPLICATE'
          ? (firstRow.duplicateReason || 'Duplicate Account Number found')
          : (firstRow.errors && firstRow.errors.length > 0 ? firstRow.errors.join(', ') : ''))
      : null;

    const messageText = isSingle
      ? `Are you sure you want to remove this ${issueType} from the current batch?\n\n${rowLabel}${rowDetails ? `\nReason: ${rowDetails}` : ''}\n\nThis record will be excluded from the import. This action cannot be undone.`
      : `Are you sure you want to remove the ${count} selected ${issueType} from the current batch?\n\nThese records will be excluded from the import. This action cannot be undone.`;

    const confirmed = await showConfirm({
      title: isSingle
        ? (firstRow.status === 'DUPLICATE' ? 'Delete Duplicate Record?' : 'Delete Error Record?')
        : `Delete ${count} Selected Records?`,
      message: messageText,
      confirmText: isSingle ? 'Delete Record' : `Delete ${count} Records`,
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) return;

    // Record the deletions for audit log
    const auditEntries = rowsToDelete.map(row => ({
      rowNum: row.rowNum,
      accountNo: row.accountNo || '—',
      customerName: row.customerName || '—',
      errors: row.errors || [],
      status: row.status,
      deletedAt: new Date().toISOString(),
      deletedBy: user?.username || user?.sub || 'Unknown',
      wizardStep,
      stepLabel: wizardStep === 1 ? 'Master Data' : wizardStep === 2 ? 'CEB Assist' : wizardStep === 3 ? 'NGEN' : 'NPAY',
      rowData: { ...row }
    }));
    setDeletedRows(prev => [...prev, ...auditEntries]);

    // Remove from preview
    setPreview(prev => {
      if (!prev || !prev.rows) return prev;
      const delKeys = new Set(rowsToDelete.map(row => row.rowNum || row.accountNo));
      const newRows = prev.rows.filter(r => {
        const rKey = r.rowNum || r.accountNo;
        return !delKeys.has(rKey);
      });
      setTimeout(() => {
        updatePreviewState(newRows);
      }, 0);
      return {
        ...prev,
        rows: newRows
      };
    });

    // Mark as deleted in corrections so backend skips during stage/merging
    setRowCorrections(prev => {
      const copy = { ...prev };
      rowsToDelete.forEach(row => {
        const key = row.rowNum || row.accountNo;
        copy[key] = { deleted: true };
      });
      return copy;
    });

    showToast(`Record removed (${rowLabel}). Summary updated.`, 'success');
  };

  const handleEditBatch = async (batch) => {
    setEditingBatch(batch);
    setEditBatchName(batch.filename || '');
  };

  const handleSaveBatchRename = async (e) => {
    e.preventDefault();
    if (!editBatchName.trim()) {
      showToast('Filename cannot be empty.', 'warning');
      return;
    }
    try {
      const res = await authFetch(`/api/officer/billing/uploads/${editingBatch.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: editBatchName.trim() })
      });
      if (res.ok) {
        showToast('Batch renamed successfully.', 'success');
        setEditingBatch(null);
        fetchHistory();
      } else {
        const data = await res.json();
        showToast(data.message || 'Failed to rename batch.', 'error');
      }
    } catch (err) {
      showToast('Error: ' + err.message, 'error');
    }
  };

  const handleDeleteBatch = async (batch) => {
    const confirmed = await showConfirm({
      title: 'Rollback Excel Batch?',
      message: `Are you absolutely sure you want to delete batch #${batch.id} ("${batch.filename}")?\n\nThis will remove all billing records created by this batch. Newly added customers from this batch will be removed if they don't have other active records. This cannot be undone.`,
      confirmText: 'Rollback Batch',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) return;

    try {
      const res = await authFetch(`/api/officer/billing/uploads/${batch.id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`Rollback complete: ${data.message || 'Batch removed.'}`, 'success');
        fetchHistory();
        if (selectedReviewBatch?.id === batch.id) {
          setSelectedReviewBatch(null);
          setActiveView('history');
        }
      } else {
        showToast(data.message || 'Failed to delete batch.', 'error');
      }
    } catch (err) {
      showToast('Error: ' + err.message, 'error');
    }
  };

  const handleSelectReviewBatch = async (batch) => {
    setSelectedReviewBatch(batch);
    setReviewStagingRows([]);
    setReviewProposals([]);
    setReviewError(null);
    setActiveView('staged-review');

    try {
      setReviewLoading(true);

      // 1. Fetch staging rows
      const rowsRes = await authFetch(`/api/officer/staging/batch/${batch.id}/rows`);
      if (!rowsRes.ok) throw new Error('Failed to load staging rows.');
      const rowsData = await rowsRes.json();

      // 2. Fetch proposals
      const propRes = await authFetch(`/api/officer/staging/batch/${batch.id}/proposals`);
      if (!propRes.ok) throw new Error('Failed to load proposals.');
      const propData = await propRes.json();

      setReviewProposals(propData);

      const parsedRows = rowsData.map((row, index) => {
        let rawData = {};
        let errorsList = [];
        try {
          rawData = JSON.parse(row.rawJson || '{}');
        } catch (e) {
          console.error("Failed to parse row raw_json", e);
        }
        try {
          const parsed = JSON.parse(row.validationErrors || '[]');
          errorsList = parsed.map(item => {
            if (typeof item === 'string') {
              return { field: 'Validation', errorMessage: item, warning: false };
            }
            return item;
          });
        } catch (e) {
          console.error("Failed to parse row validation_errors", e);
        }

        // Find if there is any pending proposal for this row
        const pendingProp = propData.find(p => p.stagingId === row.stagingId && p.status === 'PENDING');

        return {
          stagingId: row.stagingId,
          validationStatus: row.validationStatus,
          errors: errorsList,
          index: index + 1,
          rowType: row.rowType,
          pendingProposal: pendingProp,
          ...rawData
        };
      });

      setReviewStagingRows(parsedRows);
    } catch (err) {
      setReviewError(err.message || 'Error occurred while loading staging data.');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleProposeDelete = async (rowStagingId) => {
    const confirmed = await showConfirm({
      title: 'Propose Row Deletion?',
      message: 'Are you sure you want to propose deleting this staging record? This proposal will be submitted to the Admin for review.',
      confirmText: 'Propose Delete',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) return;

    try {
      const res = await authFetch(`/api/officer/staging/batch/${selectedReviewBatch.id}/row/${rowStagingId}/propose-delete`, {
        method: 'POST'
      });
      if (res.ok) {
        showToast('Deletion proposal submitted to Admin successfully.', 'success');
        handleSelectReviewBatch(selectedReviewBatch);
      } else {
        const body = await res.json();
        showToast(body.message || 'Failed to submit deletion proposal.', 'error');
      }
    } catch (e) {
      showToast('Error: ' + e.message, 'error');
    }
  };

  const handleSaveProposeEdit = async (stagingId, fields) => {
    try {
      setProposeEditStagingLoading(true);
      const res = await authFetch(`/api/officer/staging/batch/${selectedReviewBatch.id}/row/${stagingId}/propose-edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields)
      });

      if (!res.ok) {
        const body = await res.json();
        throw new Error(body.message || 'Failed to submit edit proposal.');
      }

      showToast('Edit proposal submitted to Admin successfully!', 'success');
      setEditingStagingRow(null);
      handleSelectReviewBatch(selectedReviewBatch);
    } catch (err) {
      showToast(err.message || 'Failed to propose staging row update.', 'error');
    } finally {
      setProposeEditStagingLoading(false);
    }
  };

  const handleDiscardSession = async () => {
    if (!session) return;
    const confirmed = await showConfirm({
      title: 'Discard Session?',
      message: 'Are you sure you want to discard the current import session? All staging progress will be permanently deleted and you will need to restart from Step 1.',
      confirmText: 'Discard',
      cancelText: 'Keep Session',
      type: 'danger'
    });
    if (!confirmed) return;
    try {
      await authFetch(`/api/officer/import/session/${session.sessionId}`, { method: 'DELETE' });
      setSession(null);
      setWizardStep(1);
      resetAllStepData();
      showToast('Import session discarded.', 'info');
    } catch (e) {
      showToast('Failed to discard session.', 'error');
    }
  };

  // ── File selection ────────────────────────────────────────────────────
  const handleFileSelect = (f) => {
    setFile(f);
    setPreview(null);
    setDeletedRows([]);
  };

  // ── Step 1: Master Data ───────────────────────────────────────────────
  const handleMasterPreview = async () => {
    if (!file) { showToast('Please select a Master Data file first.', 'warning'); return; }
    try {
      setUploading(true);
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetch('/api/officer/import/master-data/upload', { method: 'POST', body: fd });
      let data;
      try {
        data = await res.json();
      } catch (parseErr) {
        const text = await res.text().catch(() => '');
        showToast(text || `Preview failed (HTTP ${res.status}). Check that the file is a valid .xlsx Excel file.`, 'error');
        return;
      }
      if (!res.ok) { showToast(data.message || 'Preview failed.', 'error'); return; }
      const isolated = isolateInvalidAccountRows(data);
      setPreview(isolated);
      showToast(`Preview loaded: ${data.totalRows} rows, ${data.errorCount} errors.`, data.errorCount > 0 ? 'warning' : 'success');
    } catch (e) {
      showToast('Preview failed: ' + e.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleMasterApprove = async () => {
    if (!file || !preview) { showToast('Please preview the file first.', 'warning'); return; }
    // Critical errors that block progression
    const hasGlobalErrors = preview.globalErrors?.length > 0;
    const hasDuplicates = (preview.duplicateCount || 0) > 0;
    if (hasGlobalErrors) {
      showToast('Cannot proceed: schema/column errors detected. Please fix the Excel file and re-upload.', 'error');
      return;
    }
    if (hasDuplicates) {
      showToast('Cannot proceed: duplicate Account Numbers must be resolved or deleted before continuing.', 'error');
      return;
    }
    const totalRows = preview.rows?.length || 0;
    if (totalRows === 0) { showToast('No records to import.', 'error'); return; }
    // Non-critical errors: show confirmation before proceeding
    const pendingCount = preview.errorCount || 0;
    if (pendingCount > 0) {
      const confirmed = await showConfirm({
        title: 'Proceed with Unresolved Records?',
        message: `${pendingCount} record(s) have unresolved validation errors (missing customer details, unrecognized codes, etc.). These records will be stored in Pending status and can be corrected later by an Officer or Admin. Do you want to proceed to Step 2?`,
        confirmText: 'Yes, Proceed to Step 2',
        cancelText: 'Cancel',
        type: 'warning'
      });
      if (!confirmed) return;
    }
    try {
      setApproving(true);
      const fd = new FormData();
      // File is cached server-side during upload/preview step
      fd.append('correctionsJson', JSON.stringify(rowCorrections));
      // Bind the Billing Month + Division selected in the Customer Directory to this session.
      if (billingContext.month) fd.append('billingMonth', billingContext.month);
      if (billingContext.division) fd.append('division', billingContext.division);
      const res = await authFetch('/api/officer/import/master-data/approve', { method: 'POST', body: fd });
      let data;
      try {
        data = await res.json();
      } catch (parseErr) {
        const text = await res.text().catch(() => '');
        showToast(text || `Approval failed (HTTP ${res.status}).`, 'error');
        return;
      }
      if (!res.ok) { showToast(data.message || 'Approval failed.', 'error'); return; }
      const pendingMsg = pendingCount > 0 ? ` (${pendingCount} pending)` : '';
      showToast(`✅ Master Data approved! ${data.newCustomers} records staged${pendingMsg}.`, 'success');
      setSession({ hasActiveSession: true, sessionId: data.sessionId, stage: 'MASTER_APPROVED', masterCustomerCount: data.totalImported });
      setWizardStep(2);
      fetchHistory();
    } catch (e) {
      showToast('Approval failed: ' + e.message, 'error');
    } finally {
      setApproving(false);
    }
  };

  // ── Step 2: CEB Assist ────────────────────────────────────────────────
  const handleCebPreview = async () => {
    if (!file) { showToast('Please select a CEB Assist file first.', 'warning'); return; }
    if (!session?.sessionId) { showToast('No active import session. Please complete Step 1 first.', 'error'); return; }
    try {
      setUploading(true);
      const fd = new FormData();
      fd.append('file', file);
      fd.append('sessionId', String(session.sessionId)); // CRITICAL: backend requires sessionId to look up staged master data
      const res = await authFetch('/api/officer/import/ceb-assist/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Preview failed.', 'error'); return; }
      const isolated = isolateInvalidAccountRows(data);
      setPreview(isolated);
      showToast(`Preview loaded: ${data.totalRows} rows, ${data.matchedCount} matched, ${data.unmatchedCount} unmatched.`,
        data.unmatchedCount > 0 ? 'warning' : 'success');
    } catch (e) {
      showToast('Preview failed: ' + e.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleCebApprove = async () => {
    if (!file || !preview) { showToast('Please preview the file first.', 'warning'); return; }
    if (!session?.sessionId) { showToast('No active import session. Please start from Step 1.', 'error'); return; }
    try {
      setApproving(true);
      const fd = new FormData();
      // File is cached server-side during upload/preview step
      fd.append('correctionsJson', JSON.stringify(rowCorrections));
      const res = await authFetch(`/api/officer/import/ceb-assist/${session.sessionId}/approve`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Approval failed.', 'error'); return; }
      showToast(`✅ CEB Assist merged! ${data.updatedCount} accounts updated.`, 'success');
      setSession(prev => ({ ...prev, stage: 'CEB_APPROVED', cebAssistCount: data.updatedCount }));
      setWizardStep(3);
    } catch (e) {
      showToast('Approval failed: ' + e.message, 'error');
    } finally {
      setApproving(false);
    }
  };

  // ── Step 3: NGEN ──────────────────────────────────────────────────────
  const handleNgenPreview = async () => {
    if (!file) { showToast('Please select an NGEN file first.', 'warning'); return; }
    if (!session?.sessionId) { showToast('No active import session.', 'error'); return; }
    try {
      setUploading(true);
      const fd = new FormData();
      fd.append('file', file);
      fd.append('sessionId', String(session.sessionId));
      const res = await authFetch('/api/officer/import/ngen/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Preview failed.', 'error'); return; }
      const isolated = isolateInvalidAccountRows(data);
      setPreview(isolated);
      showToast(`Preview loaded: ${data.totalRows} rows, ${data.warningCount} unit rate warnings.`,
        data.warningCount > 0 ? 'warning' : 'success');
    } catch (e) {
      showToast('Preview failed: ' + e.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleNgenApprove = async () => {
    if (!file || !preview) { showToast('Please preview the file first.', 'warning'); return; }
    if (!session?.sessionId) { showToast('No active import session.', 'error'); return; }
    // Duplicates and validation errors do NOT block NGEN progression: a customer may have
    // multiple payment transactions within the same billing period, so duplicate Account No
    // records can be legitimate. Unresolved records stay in Pending status and remain reviewable
    // until the final comparison stages. Critical import failures (corrupt file, missing columns,
    // preview generation failure) are already handled during Preview and prevent this step entirely.
    const pendingCount = (preview.errorCount || 0) + (preview.duplicateCount || 0);
    if (pendingCount > 0) {
      const confirmed = await showConfirm({
        title: 'Proceed to Step 4 with Unresolved Records?',
        message: `${pendingCount} NGEN record(s) still have validation errors or duplicate Account Numbers. Duplicate payments within the same billing period can be valid, so these records will be kept in Pending status and remain reviewable until the final comparison stages. Do you want to proceed to Step 4?`,
        confirmText: 'Yes, Proceed to Step 4',
        cancelText: 'Cancel',
        type: 'warning'
      });
      if (!confirmed) return;
    }
    try {
      setApproving(true);
      const fd = new FormData();
      // File is cached server-side during upload/preview step
      fd.append('correctionsJson', JSON.stringify(rowCorrections));
      const res = await authFetch(`/api/officer/import/ngen/${session.sessionId}/approve`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Approval failed.', 'error'); return; }
      showToast(`✅ NGEN data merged! ${data.ngenCount} records cached.`, 'success');
      setSession(prev => ({ ...prev, stage: 'NGEN_APPROVED', ngenCount: data.ngenCount }));
      setWizardStep(4);
    } catch (e) {
      showToast('Approval failed: ' + e.message, 'error');
    } finally {
      setApproving(false);
    }
  };

  // ── Step 4: NPAY ──────────────────────────────────────────────────────
  const handleNpayPreview = async () => {
    if (!file) { showToast('Please select an NPAY file first.', 'warning'); return; }
    if (!session?.sessionId) { showToast('No active import session.', 'error'); return; }
    try {
      setUploading(true);
      const fd = new FormData();
      fd.append('file', file);
      fd.append('sessionId', String(session.sessionId));
      const res = await authFetch('/api/officer/import/npay/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Preview failed.', 'error'); return; }
      const isolated = isolateInvalidAccountRows(data);
      setPreview(isolated);
      showToast(`Preview loaded: ${data.totalRows} rows, ${data.warningCount} warnings.`,
        data.warningCount > 0 ? 'warning' : 'success');
    } catch (e) {
      showToast('Preview failed: ' + e.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleNpayApprove = async () => {
    if (!file || !preview) { showToast('Please preview the file first.', 'warning'); return; }
    if (!session?.sessionId) { showToast('No active import session.', 'error'); return; }
    // Duplicates and validation errors do NOT block NPAY progression: a customer may make
    // multiple payments, so duplicate Account No records can be legitimate. Unresolved records
    // stay in Pending status and remain reviewable until the final comparison stages. Critical
    // import failures (corrupt file, missing columns, preview generation failure) are already
    // handled during Preview and prevent this step entirely.
    const pendingCount = (preview.errorCount || 0) + (preview.duplicateCount || 0);
    if (pendingCount > 0) {
      const confirmed = await showConfirm({
        title: 'Proceed to Step 5 with Unresolved Records?',
        message: `${pendingCount} NPAY record(s) still have validation errors or duplicate Account Numbers. Customers may make multiple payments, so duplicate records can be valid — these records will be kept in Pending status and remain reviewable until the final comparison stages. Do you want to proceed and generate the Main Dataset?`,
        confirmText: 'Yes, Proceed to Step 5',
        cancelText: 'Cancel',
        type: 'warning'
      });
      if (!confirmed) return;
    }
    try {
      setApproving(true);
      const fd = new FormData();
      fd.append('correctionsJson', JSON.stringify(rowCorrections));
      const res = await authFetch(`/api/officer/import/npay/${session.sessionId}/approve`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Approval failed.', 'error'); return; }
      showToast(`✅ NPAY approved! ${data.npayCount} records cached. Generating Main Dataset...`, 'success');
      setSession(prev => ({ ...prev, stage: 'MAIN_DATASET_GENERATED', npayCount: data.npayCount, allFilesApproved: true }));
      setWizardStep(5);
      // Auto-load main dataset
      loadMainDataset(session.sessionId);
    } catch (e) {
      showToast('Approval failed: ' + e.message, 'error');
    } finally {
      setApproving(false);
    }
  };

  // ── Step 5: Main Dataset ──────────────────────────────────────────────
  const loadMainDataset = async (sid) => {
    const sessionId = sid || session?.sessionId;
    if (!sessionId) return;
    try {
      setMainDatasetLoading(true);
      const res = await authFetch(`/api/officer/import/${sessionId}/main-dataset`);
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Failed to load main dataset.', 'error'); return; }
      const rows = Array.isArray(data) ? data : (data.rows || []);
      const errorCount = rows.filter(r => r.status === 'ERROR').length;
      const warningCount = rows.filter(r => r.status === 'WARNING').length;
      const validCount = rows.filter(r => r.status === 'VALID' || r.status === 'MULTIPLE_PAYMENT').length;
      const multiplePaymentCount = rows.filter(r => r.status === 'MULTIPLE_PAYMENT' || r.isMultiplePayment).length;
      const duplicateCount = rows.filter(r => r.status === 'DUPLICATE' || r.isDuplicateEntry).length;
      const rejectedCount = rows.filter(r => r.status === 'REJECTED').length;
      setMainDataset({ rows, totalRecords: rows.length, errorCount, warningCount, validCount, multiplePaymentCount, duplicateCount, rejectedCount });
    } catch (e) {
      showToast('Failed to load main dataset: ' + e.message, 'error');
    } finally {
      setMainDatasetLoading(false);
    }
  };

  const handleApproveMainDataset = async () => {
    if (!session?.sessionId) return;
    // Only real ERRORS block approval. Warnings (mismatches / missing values) and duplicate
    // Account Numbers carried from NGEN/NPAY do NOT block — they stay reviewable in Step 6.
    const rejectedCount = mainDataset?.rejectedCount || 0;
    const warnDup = (mainDataset?.warningCount || 0) + (mainDataset?.duplicateCount || 0);
    if (warnDup > 0 || rejectedCount > 0) {
      const rejNote = rejectedCount > 0
        ? `${rejectedCount} rejected record(s) (missing billing records or zero payment amount) have been automatically moved to the Rejected list and will NOT be imported. `
        : '';
      const warnNote = warnDup > 0
        ? `${warnDup} merged record(s) still have warnings (field mismatches or missing values) or duplicate Account Numbers carried from NGEN/NPAY. These do not block approval and remain reviewable during Master Data comparison. `
        : '';
      const confirmed = await showConfirm({
        title: 'Approve Main Dataset?',
        message: `${rejNote}${warnNote}Approve and continue to Step 6?`,
        confirmText: 'Yes, Approve & Continue',
        cancelText: 'Cancel',
        type: 'warning'
      });
      if (!confirmed) return;
    }
    try {
      setApproving(true);
      const fd = new FormData();
      fd.append('correctionsJson', JSON.stringify(mainCorrections));
      const res = await authFetch(`/api/officer/import/${session.sessionId}/approve-main-dataset`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Approval failed.', 'error'); return; }
      showToast('✅ Main Dataset approved! Proceed to Step 6 — Master Data Comparison.', 'success');
      setSession(prev => ({ ...prev, stage: 'MAIN_DATASET_APPROVED' }));
      setWizardStep(6);
      // Auto-load master comparison
      loadMasterComparison(session.sessionId);
    } catch (e) {
      showToast('Approval failed: ' + e.message, 'error');
    } finally {
      setApproving(false);
    }
  };

  // Posts current corrections to the Step 5 revalidate endpoint and refreshes the merged dataset.
  const revalidateWithCorrections = async (corrections, successMsg) => {
    if (!session?.sessionId) return;
    try {
      setMainRevalidating(true);
      const fd = new FormData();
      fd.append('correctionsJson', JSON.stringify(corrections));
      const res = await authFetch(`/api/officer/import/${session.sessionId}/revalidate-main-dataset`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Revalidation failed.', 'error'); return; }
      const rows = Array.isArray(data) ? data : (data.rows || []);
      const errorCount = rows.filter(r => r.status === 'ERROR').length;
      const warningCount = rows.filter(r => r.status === 'WARNING').length;
      const validCount = rows.filter(r => r.status === 'VALID' || r.status === 'MULTIPLE_PAYMENT').length;
      const multiplePaymentCount = rows.filter(r => r.status === 'MULTIPLE_PAYMENT' || r.isMultiplePayment).length;
      const duplicateCount = rows.filter(r => r.status === 'DUPLICATE' || r.isDuplicateEntry).length;
      const rejectedCount = rows.filter(r => r.status === 'REJECTED').length;
      setMainDataset({ rows, totalRecords: rows.length, errorCount, warningCount, validCount, multiplePaymentCount, duplicateCount, rejectedCount });
      if (successMsg) showToast(successMsg, 'success');
    } catch (e) {
      showToast('Revalidation failed: ' + e.message, 'error');
    } finally {
      setMainRevalidating(false);
    }
  };

  const handleMainRevalidate = () => revalidateWithCorrections(mainCorrections, 'Main Dataset revalidated.');

  const handleMainEditRow = (row) => {
    setEditingMainRow(row);
    setEditingMainFields({
      prevReadingDate: row.prevReadingDate ?? '',
      currReadingDate: row.currReadingDate ?? '',
      kwhImport: row.kwhImport ?? '',
      kwhExport: row.kwhExport ?? '',
      kwhSales: row.kwhSales ?? '',
      ngenUnitRate: row.ngenUnitRate ?? '',
      ngenNetType: row.ngenNetType ?? '',
      salesAmount: row.salesAmount ?? '',
      ngenBillSetOff: row.ngenBillSetOff ?? '',
      ngenRetentionMoney: row.ngenRetentionMoney ?? '',
      paymentSettled: row.paymentSettled ?? '',
      npayName: row.npayName ?? '',
      npayNetType: row.npayNetType ?? '',
      npayEnergyPurchase: row.npayEnergyPurchase ?? '',
      npayBillSetOff: row.npayBillSetOff ?? '',
      npayRetentionMoney: row.npayRetentionMoney ?? '',
      npayPayment: row.npayPayment ?? ''
    });
  };

  const handleSaveMainCorrection = async () => {
    if (!editingMainRow) return;
    const key = String(editingMainRow.rowNum ?? editingMainRow.accountNo);
    const numKeys = ['kwhImport', 'kwhExport', 'kwhSales', 'ngenUnitRate', 'salesAmount', 'ngenBillSetOff', 'ngenRetentionMoney', 'paymentSettled', 'npayEnergyPurchase', 'npayBillSetOff', 'npayRetentionMoney', 'npayPayment'];
    const cleaned = {};
    Object.entries(editingMainFields).forEach(([k, v]) => {
      if (numKeys.includes(k)) {
        cleaned[k] = (v === '' || v === null) ? null : (isNaN(Number(v)) ? v : Number(v));
      } else {
        cleaned[k] = (v === '' ? null : v);
      }
    });
    const nextCorrections = { ...mainCorrections, [key]: { ...(mainCorrections[key] || {}), ...cleaned } };
    setMainCorrections(nextCorrections);
    setEditingMainRow(null);
    await revalidateWithCorrections(nextCorrections, 'Row updated and revalidated.');
  };

  const handleMainDeleteRow = async (row) => {
    const confirmed = await showConfirm({
      title: 'Delete Merged Record?',
      message: `Remove the merged record for Account No: ${row.accountNo || row.rowNum} from the Main Dataset?\n\nThe underlying CEB Assist, NGEN, and NPAY source records are NOT affected — this only excludes the merged row from the final import.`,
      confirmText: 'Delete Record',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) return;
    const key = String(row.rowNum ?? row.accountNo);
    const nextCorrections = { ...mainCorrections, [key]: { deleted: true } };
    setMainCorrections(nextCorrections);
    await revalidateWithCorrections(nextCorrections, 'Merged record removed from Main Dataset.');
  };

  // ── Step 5: grouped Duplicate review — "Keep preferred record" ──────────
  // Keeps the chosen duplicate occurrence and removes every other occurrence in the same
  // Account No group. This reuses the existing correction/revalidate mechanism only (each
  // removed record is flagged { deleted: true }); no merge, comparison, validation or
  // approval logic is altered.
  const handleKeepPreferredDuplicate = async (members, keepRow) => {
    const keepKey = String(keepRow.rowNum ?? keepRow.accountNo);
    const others = (members || []).filter(m => String(m.rowNum ?? m.accountNo) !== keepKey);
    if (others.length === 0) { showToast('This is the only remaining record in the group.', 'info'); return; }
    const confirmed = await showConfirm({
      title: 'Keep This Record?',
      message: `Keep the selected duplicate for Account No: ${keepRow.accountNo || keepRow.rowNum} and remove the other ${others.length} duplicate occurrence(s)?\n\nThe underlying CEB Assist, NGEN and NPAY source records are NOT affected.`,
      confirmText: 'Keep This, Remove Others',
      cancelText: 'Cancel',
      type: 'warning'
    });
    if (!confirmed) return;
    const next = { ...mainCorrections };
    others.forEach(m => { next[String(m.rowNum ?? m.accountNo)] = { deleted: true }; });
    setMainCorrections(next);
    await revalidateWithCorrections(next, 'Kept the preferred record; other duplicate occurrences removed.');
  };

  // ── Step 6: Master Data Comparison ──────────────────────────────────────
  const loadMasterComparison = async (sid) => {
    const sessionId = sid || session?.sessionId;
    if (!sessionId) return;
    try {
      setMasterComparisonLoading(true);
      const res = await authFetch(`/api/officer/import/${sessionId}/compare-master`);
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Comparison failed.', 'error'); return; }
      const rows = data.rows || [];
      const vs = data.validationSummary || data || {};

      setMasterComparison({
        rows,
        totalRecords: vs.totalRecords ?? rows.length,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });
      setNameMismatchSelected([]);
      setUnitRateMismatchSelected([]);
      setNetTypeMismatchSelected([]);
      setAgreementExpirySelected([]);
    } catch (e) {
      showToast('Comparison failed: ' + e.message, 'error');
    } finally {
      setMasterComparisonLoading(false);
    }
  };

  const handleApproveMasterComparison = async () => {
    if (!session?.sessionId) return;
    // Step 6 approval is ALWAYS allowed. Validation errors, warnings, duplicates and
    // name / unit-rate / net-type mismatches never block approval — they are saved as-is.
    // If any records still carry unresolved issues, confirm before archiving them; nothing
    // is ever auto-removed or auto-corrected.
    const mc = masterComparison || {};
    const mcRows = mc.rows || [];
    const duplicateCount = mcRows.filter(r => r.status === 'DUPLICATE' || r.hasDuplicateSources || r.isDuplicateEntry).length;
    const issueCount = (mc.errorCount || 0) + (mc.warningCount || 0)
      + (mc.nameMismatchCount || 0) + (mc.unitRateMismatchCount || 0) + (mc.netTypeMismatchCount || 0)
      + duplicateCount;
    if (issueCount > 0) {
      const proceed = await showConfirm({
        title: 'Save records with validation issues?',
        message: 'Some records still contain validation issues. Do you want to continue and save them to the Monthly Customer Directory?',
        confirmText: 'Continue & Save',
        cancelText: 'Go Back',
        type: 'warning'
      });
      if (!proceed) return;
    }
    try {
      setApproving(true);
      const fd = new FormData();
      fd.append('correctionsJson', JSON.stringify(mainCorrections));
      const res = await authFetch(`/api/officer/import/${session.sessionId}/approve-master-comparison`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Approval failed.', 'error'); return; }
      showToast('✅ Master Data comparison approved!', 'success');
      setSession(prev => ({ ...prev, stage: 'MASTER_COMPARISON_APPROVED' }));
      // Before finalizing, let the user name & archive this month's Customer Directory snapshot.
      openDirectoryNaming();
    } catch (e) {
      showToast('Approval failed: ' + e.message, 'error');
    } finally {
      setApproving(false);
    }
  };

  // ── Step 6: Approve Name Mismatch (single or bulk) ──────────────────────
  // Confirms the flagged NPAY / Master Data names refer to the same customer. Approved
  // records are marked name-valid: removed from the Name Mismatch Review list, their Valid
  // count increases and Name Mismatch count decreases, with a server-side audit log of who
  // approved and when. The underlying name comparison is not re-run — approvals are cached
  // server-side so subsequent comparisons treat these accounts as a match.
  const handleApproveNames = async (accountNos) => {
    const sessionId = session?.sessionId;
    if (!sessionId) return;
    const accts = (accountNos || []).filter(a => a != null && String(a).trim() !== '');
    if (accts.length === 0) { showToast('No Name Mismatch records selected.', 'error'); return; }
    try {
      setNameApproving(true);
      const fd = new FormData();
      fd.append('accountNosJson', JSON.stringify(accts));
      const res = await authFetch(`/api/officer/import/${sessionId}/approve-name-mismatch`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Name approval failed.', 'error'); return; }
      const approvedSet = new Set((data.approvedAccounts || accts).map(a => String(a).trim()));
      // Patch the Step 6 rows locally: flip approved accounts to a name MATCH and refresh
      // the validation summary (Name Mismatch ↓, Valid ↑) without re-running the comparison.
      const vs = data.validationSummary || data || {};
      setMasterComparison({
        rows: data.rows || [],
        totalRecords: vs.totalRecords ?? 0,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });
      setNameMismatchSelected(prev => prev.filter(a => !approvedSet.has(String(a).trim())));
      showToast(`✅ ${data.approvedCount ?? approvedSet.size} name mismatch record(s) approved as Valid.`, 'success');
    } catch (e) {
      showToast('Name approval failed: ' + e.message, 'error');
    } finally {
      setNameApproving(false);
    }
  };

  // ── Step 6: Approve Unit Rate Mismatch (single or bulk) ─────────────────
  // Confirms the difference between the Master Data Unit Rate and the Main Data Set (NGEN)
  // Unit Rate is acceptable. Approved records are marked unit-rate-valid: removed from the Unit
  // Rate Mismatch Review list, their Valid count increases and Unit Rate Mismatch count
  // decreases, with a server-side audit log of who approved and when. The comparison is not
  // re-run — approvals are cached server-side (against the approved rate pair) so the record is
  // not re-flagged unless the Unit Rate changes.
  const handleApproveUnitRates = async (accountNos) => {
    const sessionId = session?.sessionId;
    if (!sessionId) return;
    const accts = (accountNos || []).filter(a => a != null && String(a).trim() !== '');
    if (accts.length === 0) { showToast('No Unit Rate Mismatch records selected.', 'error'); return; }
    try {
      setUnitRateApproving(true);
      const fd = new FormData();
      fd.append('accountNosJson', JSON.stringify(accts));
      const res = await authFetch(`/api/officer/import/${sessionId}/approve-unit-rate-mismatch`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Unit rate approval failed.', 'error'); return; }
      const approvedSet = new Set((data.approvedAccounts || accts).map(a => String(a).trim()));
      // Patch the Step 6 rows locally: flip approved accounts to a unit rate MATCH and refresh
      // the validation summary (Unit Rate Mismatch ↓, Valid ↑) without re-running the comparison.
      const vs = data.validationSummary || data || {};
      setMasterComparison({
        rows: data.rows || [],
        totalRecords: vs.totalRecords ?? 0,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });
      setUnitRateMismatchSelected(prev => prev.filter(a => !approvedSet.has(String(a).trim())));
      showToast(`✅ ${data.approvedCount ?? approvedSet.size} unit rate mismatch record(s) approved as Valid.`, 'success');
    } catch (e) {
      showToast('Unit rate approval failed: ' + e.message, 'error');
    } finally {
      setUnitRateApproving(false);
    }
  };

  // ── Step 6: Approve Net Type Mismatch (single or bulk) ──────────────────
  // Confirms the difference between the Master Data Net Type and the Main Data Set Net Type is
  // acceptable. Approved records are marked net-type-valid: removed from the Net Type Mismatch
  // Review list, their Valid count increases and Net Type Mismatch count decreases, with a
  // server-side audit log of who approved and when. The comparison is not re-run — approvals are
  // cached server-side (against the approved normalized pair) so the record is not re-flagged
  // unless a Net Type value changes.
  const handleApproveNetTypes = async (accountNos) => {
    const sessionId = session?.sessionId;
    if (!sessionId) return;
    const accts = (accountNos || []).filter(a => a != null && String(a).trim() !== '');
    if (accts.length === 0) { showToast('No Net Type Mismatch records selected.', 'error'); return; }
    try {
      setNetTypeApproving(true);
      const fd = new FormData();
      fd.append('accountNosJson', JSON.stringify(accts));
      const res = await authFetch(`/api/officer/import/${sessionId}/approve-net-type-mismatch`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Net type approval failed.', 'error'); return; }
      const approvedSet = new Set((data.approvedAccounts || accts).map(a => String(a).trim()));
      // Patch the Step 6 rows locally: flip approved accounts to a net type MATCH and refresh
      // the validation summary (Net Type Mismatch ↓, Valid ↑) without re-running the comparison.
      const vs = data.validationSummary || data || {};
      setMasterComparison({
        rows: data.rows || [],
        totalRecords: vs.totalRecords ?? 0,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });
      setNetTypeMismatchSelected(prev => prev.filter(a => !approvedSet.has(String(a).trim())));
      showToast(`✅ ${data.approvedCount ?? approvedSet.size} net type mismatch record(s) approved as Valid.`, 'success');
    } catch (e) {
      showToast('Net type approval failed: ' + e.message, 'error');
    } finally {
      setNetTypeApproving(false);
    }
  };

  // ── Step 6: Edit a single mismatched field then revalidate only that record ──
  // Available per record in each Mismatch Review section (Name → Name, Unit Rate → Unit Rate,
  // Net Type → Net Type). The server updates only the edited field, re-runs the SAME comparison
  // for that one record and reports whether the mismatch is resolved. If resolved the record is
  // flipped to a MATCH locally (leaves the review list, Valid ↑, mismatch count ↓); otherwise it
  // stays in review. The comparison/validation logic itself is not changed.
  const handleEditMismatch = async (field, accountNo, newValue) => {
    const sessionId = session?.sessionId;
    if (!sessionId) return;
    const flagKeyByField = {
      name: 'nameMatch',
      unitRate: 'unitRateMatch',
      masterUnitRate: 'unitRateMatch',
      bothUnitRates: 'unitRateMatch',
      netType: 'netTypeMatch',
      bothNetTypes: 'netTypeMatch',
      masterNetType: 'netTypeMatch'
    };
    const flagKey = flagKeyByField[field];
    if (!flagKey) return;
    try {
      setEditMismatchSaving(true);
      const fd = new FormData();
      fd.append('accountNo', String(accountNo));
      fd.append('field', field);
      fd.append('newValue', newValue == null ? '' : String(newValue));
      const res = await authFetch(`/api/officer/import/${sessionId}/edit-mismatch-field`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Edit failed.', 'error'); return; }
      const acc = String(accountNo).trim();
      const newFlag = data.flag; // 'MATCH' (resolved) or 'MISMATCH'
      // Patch the edited row locally (value + new flag) and refresh the validation summary counts.
      const vs = data.validationSummary || data || {};
      setMasterComparison({
        rows: data.rows || [],
        totalRecords: vs.totalRecords ?? 0,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });
      // If resolved, drop it from the relevant bulk-selection set.
      if (data.resolved || newFlag === 'MATCH') {
        if (field === 'name') setNameMismatchSelected(prev => prev.filter(x => String(x).trim() !== acc));
        if (field === 'unitRate' || field === 'masterUnitRate') setUnitRateMismatchSelected(prev => prev.filter(x => String(x).trim() !== acc));
        if (field === 'netType') setNetTypeMismatchSelected(prev => prev.filter(x => String(x).trim() !== acc));
      }
      setEditingMismatch(null);
      setEditMismatchValue('');
      showToast(
        (data.resolved || newFlag === 'MATCH') ? '✅ Mismatch resolved — record marked Valid.' : '✏️ Value updated — still a mismatch, kept in review.',
        (data.resolved || newFlag === 'MATCH') ? 'success' : 'info'
      );
    } catch (e) {
      showToast('Edit failed: ' + e.message, 'error');
    } finally {
      setEditMismatchSaving(false);
    }
  };

  const handleSaveDualNames = async (accountNo) => {
    const combinedValue = `${editMasterNameValue}|${editUploadedNameValue}`;
    await handleEditMismatch('name', accountNo, combinedValue);
  };

  const handleEditBothUnitRates = async (accountNo, masterValue, mainValue) => {
    const sessionId = session?.sessionId;
    if (!sessionId) return;
    try {
      setEditMismatchSaving(true);
      const fd = new FormData();
      fd.append('accountNo', String(accountNo));
      fd.append('field', 'bothUnitRates');
      fd.append('newValue', `${masterValue ?? ''}|${mainValue ?? ''}`);
      const res = await authFetch(`/api/officer/import/${sessionId}/edit-mismatch-field`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Edit failed.', 'error'); return; }
      const acc = String(accountNo).trim();
      const newFlag = data.flag;

      const vs = data.validationSummary || data || {};
      setMasterComparison({
        rows: data.rows || [],
        totalRecords: vs.totalRecords ?? 0,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });

      if (data.resolved || newFlag === 'MATCH') {
        setUnitRateMismatchSelected(prev => prev.filter(x => String(x).trim() !== acc));
      }

      setEditingMismatch(null);
      setEditMasterRateValue('');
      setEditMainRateValue('');
      showToast(
        (data.resolved || newFlag === 'MATCH') ? '✅ Unit Rate mismatch resolved — record marked Valid.' : '✏️ Unit Rates updated — still a mismatch, kept in review.',
        (data.resolved || newFlag === 'MATCH') ? 'success' : 'info'
      );
    } catch (e) {
      showToast('Edit failed: ' + e.message, 'error');
    } finally {
      setEditMismatchSaving(false);
    }
  };

  const handleEditBothNetTypes = async (accountNo, masterValue, mainValue) => {
    const sessionId = session?.sessionId;
    if (!sessionId) return;
    try {
      setEditMismatchSaving(true);
      const fd = new FormData();
      fd.append('accountNo', String(accountNo));
      fd.append('field', 'bothNetTypes');
      fd.append('newValue', `${masterValue ?? ''}|${mainValue ?? ''}`);
      const res = await authFetch(`/api/officer/import/${sessionId}/edit-mismatch-field`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Edit failed.', 'error'); return; }
      const acc = String(accountNo).trim();
      const newFlag = data.flag;

      const vs = data.validationSummary || data || {};
      setMasterComparison({
        rows: data.rows || [],
        totalRecords: vs.totalRecords ?? 0,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });

      if (data.resolved || newFlag === 'MATCH') {
        setNetTypeMismatchSelected(prev => prev.filter(x => String(x).trim() !== acc));
      }

      setEditingMismatch(null);
      setEditMasterNetTypeValue('');
      setEditMainNetTypeValue('');
      showToast(
        (data.resolved || newFlag === 'MATCH') ? '✅ Net Type mismatch resolved — record marked Valid.' : '✏️ Net Types updated — still a mismatch, kept in review.',
        (data.resolved || newFlag === 'MATCH') ? 'success' : 'info'
      );
    } catch (e) {
      showToast('Edit failed: ' + e.message, 'error');
    } finally {
      setEditMismatchSaving(false);
    }
  };

  // ── Step 6: Agreement Expiry Review — Edit Unit Rate (single record) ───────
  // Saves ONLY the Unit Rate through the existing edit-mismatch-field endpoint (field
  // 'unitRate'), which persists the value server-side with its own audit entry and re-runs
  // just that record's unit rate check — no other comparison/validation logic is touched.
  // The record is updated immediately in the local Step 6 rows and an audit log entry
  // (old value, new value, edited by, edited time) is kept for the review section.
  const handleSaveAgreementRate = async (row, newValue, { silent = false } = {}) => {
    const sessionId = session?.sessionId;
    if (!sessionId) return false;
    const acc = String(row.accountNo || '').trim();
    if (!acc) { if (!silent) showToast('Record has no Account Number — Unit Rate cannot be saved.', 'error'); return false; }
    const parsed = Number(newValue);
    if (newValue === '' || newValue == null || isNaN(parsed) || parsed < 0) {
      if (!silent) showToast('Enter a valid Unit Rate.', 'error');
      return false;
    }
    const oldValue = row.mainUnitRate ?? row.unitRate ?? row.effectiveUnitRate ?? null;
    try {
      const fd = new FormData();
      fd.append('accountNo', acc);
      fd.append('field', 'unitRate');
      fd.append('newValue', String(parsed));
      const res = await authFetch(`/api/officer/import/${sessionId}/edit-mismatch-field`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { if (!silent) showToast(data.message || 'Unit Rate update failed.', 'error'); return false; }
      const newFlag = data.flag; // 'MATCH' or 'MISMATCH' from the unchanged comparison logic
      // Patch the record immediately in the local Step 6 rows and refresh the summary counts.
      const vs = data.validationSummary || data || {};
      setMasterComparison({
        rows: data.rows || [],
        totalRecords: vs.totalRecords ?? 0,
        uniqueCustomers: vs.uniqueCustomers ?? 0,
        validCount: vs.validCount ?? 0,
        errorCount: vs.errorCount ?? 0,
        warningCount: vs.warningCount ?? 0,
        duplicateCount: vs.duplicateCount ?? 0,
        newCustomersCount: vs.newCustomersCount ?? 0,
        existingCustomersCount: vs.existingCustomersCount ?? 0,
        missingDetailsCount: vs.missingDetailsCount ?? 0,
        noBillingDataCount: vs.noBillingDataCount ?? 0,
        nameMismatchCount: vs.nameMismatchCount ?? 0,
        unitRateMismatchCount: vs.unitRateMismatchCount ?? 0,
        netTypeMismatchCount: vs.netTypeMismatchCount ?? 0,
        agreementExpiredCount: vs.agreementExpiredCount ?? 0,
        agreementExpiringSoonCount: vs.agreementExpiringSoonCount ?? 0,
        matchedCount: vs.matchedCount ?? 0,
        mismatchCount: vs.mismatchCount ?? 0,
        notFoundCount: vs.notFoundCount ?? 0
      });
      // Keep the Agreement Expiry Review audit log: old value, new value, edited by, edited time.
      setAgreementRateAudit(prevLog => [{
        accountNo: acc,
        refNo: row.refNo || '—',
        customerName: row.customerName || '—',
        oldValue: oldValue,
        newValue: parsed,
        editedBy: user?.username || 'Unknown',
        editedAt: new Date().toISOString()
      }, ...prevLog]);
      if (!silent) showToast(`✅ Unit Rate updated for Account ${acc}.`, 'success');
      return true;
    } catch (e) {
      if (!silent) showToast('Unit Rate update failed: ' + e.message, 'error');
      return false;
    }
  };

  // ── Step 6: Agreement Expiry Review — inline single edit wrapper ──────────
  const handleSaveAgreementRateInline = async (row) => {
    setAgreementRateSaving(true);
    const ok = await handleSaveAgreementRate(row, agreementRateValue);
    setAgreementRateSaving(false);
    if (ok) { setEditingAgreementRate(null); setAgreementRateValue(''); }
  };

  // ── Step 6: Agreement Expiry Review — Bulk Edit Unit Rate ─────────────────
  // Applies one Unit Rate to every selected record (each save is persisted and audited
  // individually through the same single-record path).
  const handleBulkAgreementRateEdit = async (rows) => {
    const parsed = Number(bulkRateValue);
    if (bulkRateValue === '' || isNaN(parsed) || parsed < 0) { showToast('Enter a valid Unit Rate.', 'error'); return; }
    const targets = rows.filter(r => agreementExpirySelected.includes(String(r.accountNo)));
    if (targets.length === 0) { showToast('No records selected.', 'error'); return; }
    setAgreementRateSaving(true);
    let okCount = 0;
    for (const row of targets) {
      // Sequential so each edit gets its own server-side + local audit entry.
      const ok = await handleSaveAgreementRate(row, parsed, { silent: true });
      if (ok) okCount++;
    }
    setAgreementRateSaving(false);
    setBulkRateEditOpen(false);
    setBulkRateValue('');
    showToast(
      okCount === targets.length
        ? `✅ Unit Rate updated for ${okCount} record(s).`
        : `⚠️ Unit Rate updated for ${okCount} of ${targets.length} record(s).`,
      okCount === targets.length ? 'success' : 'error'
    );
  };

  // ── Step 6: Agreement Expiry Review — Approve (single or bulk) ────────────
  // Marks the selected agreement records as reviewed for this session (who / when).
  // This is purely an additional review acknowledgement — it does not alter the
  // existing merge, validation, mismatch detection or approval logic in any way.
  const handleApproveAgreements = (accountNos) => {
    const accts = (accountNos || []).map(a => String(a).trim()).filter(a => a !== '');
    if (accts.length === 0) { showToast('No Agreement Expiry records selected.', 'error'); return; }
    const stamp = { approvedBy: user?.username || 'Unknown', approvedAt: new Date().toISOString() };
    setAgreementApproved(prev => {
      const copy = { ...prev };
      accts.forEach(a => { copy[a] = stamp; });
      return copy;
    });
    setAgreementExpirySelected(prev => prev.filter(a => !accts.includes(String(a).trim())));
    showToast(`✅ ${accts.length} agreement record(s) marked as reviewed.`, 'success');
  };

  const handleFinalize = async (sid) => {
    const sessionId = sid || session?.sessionId;
    if (!sessionId) return;
    try {
      setApproving(true);
      const fd = new FormData();
      fd.append('correctionsJson', JSON.stringify(mainCorrections));
      const res = await authFetch(`/api/officer/import/${sessionId}/finalize`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { showToast(data.message || 'Finalization failed.', 'error'); return; }
      showToast(`🎉 Import Complete! ${data.billingRecordsCreated} billing records created. Customers added to directory.`, 'success');
      setSession(null);
      setWizardStep(1);
      resetAllStepData();
      setMainDataset(null);
      setMasterComparison(null);
      setMainCorrections({});
      fetchHistory();
      setActiveView('history');
    } catch (e) {
      showToast('Finalization failed: ' + e.message, 'error');
    } finally {
      setApproving(false);
    }
  };

  // ── Monthly Customer Directory archive (post Step 6 approval) ──────────────
  // Derives the billing month label the same way Step 6 does (most frequent reading month),
  // without touching any comparison/validation logic.
  const computeBillingMonthLabel = (rows) => {
    const counts = {};
    (rows || []).forEach(r => {
      const d = parseFlexibleDate(r.currReadingDate) || parseFlexibleDate(r.prevReadingDate);
      if (d) { const k = `${d.getUTCFullYear()}-${d.getUTCMonth()}`; counts[k] = (counts[k] || 0) + 1; }
    });
    let best = null;
    Object.entries(counts).forEach(([k, c]) => { if (!best || c > best[1]) best = [k, c]; });
    if (!best) { const now = new Date(); return now.toLocaleString('en-US', { month: 'long', year: 'numeric' }); }
    const [y, m] = best[0].split('-').map(Number);
    return new Date(Date.UTC(y, m, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  };

  const openDirectoryNaming = () => {
    // Prefer the Month + Division the session was started for; fall back to deriving the
    // month from reading dates exactly as before for imports without directory context.
    const label = billingContext.month || computeBillingMonthLabel(masterComparison?.rows);
    setDirectoryBillingMonth(label);
    setDirectoryName(billingContext.division ? `${label} – ${billingContext.division} Billing` : `${label} Billing`);
    setShowDirectoryNaming(true);
  };

  // Archives the approved dataset as a permanent monthly snapshot, then runs the existing
  // finalize flow unchanged.
  const handleConfirmSaveDirectory = async () => {
    const sid = session?.sessionId;
    if (!sid) return;
    try {
      setSavingDirectory(true);
      setSaveProgressStage('Archiving directory snapshot...');
      const summary = masterComparison ? {
        totalRecords: masterComparison.totalRecords,
        validCount: masterComparison.validCount,
        warningCount: masterComparison.warningCount,
        errorCount: masterComparison.errorCount,
        nameMismatchCount: masterComparison.nameMismatchCount,
        unitRateMismatchCount: masterComparison.unitRateMismatchCount,
        netTypeMismatchCount: masterComparison.netTypeMismatchCount,
        masterOnlyCount: masterComparison.masterOnlyCount,
        rejectedCount: masterComparison.rejectedCount,
      } : {};
      const fd = new FormData();
      fd.append('datasetName', directoryName || '');
      fd.append('billingMonth', directoryBillingMonth || '');
      fd.append('division', billingContext.division || '');
      fd.append('validationSummaryJson', JSON.stringify(summary));
      fd.append('correctionsJson', JSON.stringify(mainCorrections));
      const res = await authFetch(`/api/officer/import/${sid}/save-directory`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { 
        showToast({
          title: 'Upload Failed',
          message: data.message || "We couldn't save the customer directory. Please try again.",
          type: 'error'
        }); 
        setSavingDirectory(false); 
        return; 
      }

      // Finalize and stage the records immediately
      setSaveProgressStage('Staging records for admin review...');
      const finFd = new FormData();
      finFd.append('correctionsJson', JSON.stringify(mainCorrections));
      const finRes = await authFetch(`/api/officer/import/${sid}/finalize`, { method: 'POST', body: finFd });
      const finData = await finRes.json();
      if (!finRes.ok) {
        showToast(finData.message || 'Finalization failed.', 'error');
        setSavingDirectory(false);
        setShowDirectoryNaming(false);
        return;
      }

      showToast(`🎉 Import Complete! ${finData.billingRecordsCreated || 0} billing records created and customer directory archived.`, 'success');
      setShowDirectoryNaming(false);
      setSavingDirectory(false);
      setSession(null);
      setWizardStep(1);
      resetAllStepData();
      setMainDataset(null);
      setMasterComparison(null);
      setMainCorrections({});
      fetchHistory();
      setActiveView('history');
    } catch (e) {
      showToast({
        title: 'Upload Failed',
        message: 'Failed to save Monthly Directory: ' + e.message,
        type: 'error'
      });
      setSavingDirectory(false);
    }
  };

  const isAdmin = user?.roles?.includes('ROLE_ADMIN') || user?.role === 'ADMIN';

  // ════════════════════════════════════════════════════════════════════════
  //  RENDER HELPERS
  // ════════════════════════════════════════════════════════════════════════

  const renderRejectedRecordsSection = (step) => {
    const list = deletedRows.filter(d => d.wizardStep === step);
    if (list.length === 0) return null;

    return (
      <div style={{ marginTop: '1.25rem' }}>
        {/* Toggle header */}
        <button
          onClick={() => setShowDeletedLog(!showDeletedLog)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            background: showDeletedLog ? '#FEF2F2' : '#FFFFFF',
            border: '1px solid #FECACA',
            borderRadius: showDeletedLog ? '10px 10px 0 0' : 10,
            padding: '0.7rem 1.2rem',
            cursor: 'pointer',
            color: '#DC2626',
            fontWeight: 700,
            fontSize: '0.84rem',
            width: '100%',
            justifyContent: 'space-between',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
            transition: 'all 0.2s ease'
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Trash2 size={15} color="#DC2626" />
            Deleted / Rejected Records ({list.length})
          </span>
          <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 600 }}>
            {showDeletedLog ? '▲ Hide' : '▼ Show'}
          </span>
        </button>

        {/* Expandable table */}
        {showDeletedLog && (
          <div style={{
            border: '1px solid #FECACA',
            borderTop: 'none',
            borderRadius: '0 0 10px 10px',
            overflow: 'hidden',
            background: '#FFFFFF',
            boxShadow: '0 2px 8px rgba(220,38,38,0.06)'
          }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
              <thead>
                <tr style={{ background: '#FEF2F2', borderBottom: '1px solid #FECACA' }}>
                  {['Row', 'Account No', 'Customer Name', 'Rejection Reason', 'Date / Time', 'Actions'].map(h => (
                    <th key={h} style={{
                      padding: '0.65rem 0.85rem',
                      textAlign: 'left',
                      fontWeight: 700,
                      color: '#B91C1C',
                      fontSize: '0.72rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px'
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((d, i) => (
                  <tr key={i} style={{
                    borderBottom: '1px solid #FEE2E2',
                    background: i % 2 === 0 ? '#FFFFFF' : '#FFF5F5',
                    transition: 'background 0.15s ease'
                  }}>
                    <td style={{ padding: '0.6rem 0.85rem', color: '#64748B', fontWeight: 600 }}>{d.rowNum}</td>
                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', fontWeight: 700, color: '#0F172A' }}>
                      {d.accountNo && String(d.accountNo).trim() !== '' && d.accountNo !== '—'
                        ? d.accountNo
                        : <span style={{ color: '#DC2626', fontStyle: 'italic', fontWeight: 700, fontSize: '0.73rem', background: '#FEE2E2', padding: '0.15rem 0.45rem', borderRadius: 4 }}>Empty</span>
                      }
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem', color: '#334155' }}>{d.customerName || '—'}</td>
                    <td style={{ padding: '0.6rem 0.85rem', color: '#DC2626', fontSize: '0.74rem', fontWeight: 500 }}>
                      {d.errors && d.errors.length > 0 ? d.errors.join(', ') : 'Deleted by user'}
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem', fontFamily: 'monospace', color: '#64748B', fontSize: '0.72rem' }}>
                      {new Date(d.deletedAt).toLocaleString()}
                    </td>
                    <td style={{ padding: '0.6rem 0.85rem' }}>
                      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                        <button
                          onClick={() => handleRestoreRow(d)}
                          title="Restore this record to the main list"
                          style={{
                            padding: '0.3rem 0.65rem',
                            background: '#DCFCE7',
                            border: '1px solid #86EFAC',
                            color: '#15803D',
                            borderRadius: 6,
                            fontSize: '0.7rem',
                            cursor: 'pointer',
                            fontWeight: 700,
                            transition: 'all 0.15s'
                          }}
                        >
                          Restore
                        </button>
                        <button
                          onClick={() => handleCorrectRow(d, true)}
                          title="Edit and correct this record"
                          style={{
                            padding: '0.3rem 0.65rem',
                            background: '#EFF6FF',
                            border: '1px solid #BFDBFE',
                            color: '#2563EB',
                            borderRadius: 6,
                            fontSize: '0.7rem',
                            cursor: 'pointer',
                            fontWeight: 700,
                            transition: 'all 0.15s'
                          }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handlePermanentDeleteRow(d)}
                          title="Permanently remove this record"
                          style={{
                            padding: '0.3rem 0.65rem',
                            background: '#FEE2E2',
                            border: '1px solid #FECACA',
                            color: '#DC2626',
                            borderRadius: 6,
                            fontSize: '0.7rem',
                            cursor: 'pointer',
                            fontWeight: 700,
                            transition: 'all 0.15s'
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  const renderStep1 = () => (
    <div>
      {/* Step 1 Info Box with Column Pills & Download Template */}
      <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.75)', borderRadius: 20, padding: '1.35rem 1.6rem', marginBottom: '1.75rem', boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start', flex: 1 }}>
            <div style={{ width: 44, height: 44, borderRadius: 14, background: 'rgba(0, 122, 255, 0.1)', border: '1px solid rgba(0, 122, 255, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Info size={22} color="#007AFF" />
            </div>
            <div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>Step 1 — Master Data Upload</div>
              <div style={{ fontSize: '0.86rem', color: '#64748B', marginTop: '0.25rem' }}>
                Upload the customer master data Excel sheet. Required columns (16):
              </div>

              {/* Column Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.9rem' }}>
                {[
                  'Account No', 'Customer Name', 'Address', 'Ref. No.', 'Cost Code',
                  'Mobile Number', 'Panel Capacity', 'Capacity', 'Agreement Date',
                  'Bank Code', 'Branch Code', 'Bank Account No', 'Type', 'Unit Rate',
                  'Fix/Variable', 'Exp'
                ].map(col => (
                  <span key={col} style={{
                    padding: '0.28rem 0.8rem', borderRadius: 9999,
                    background: '#F1F5F9', border: '1px solid #E2E8F0',
                    color: '#334155', fontSize: '0.75rem', fontWeight: 600,
                    boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
                  }}>
                    {col}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              showToast('Master Data Template download started...', 'info');
            }}
            style={{
              padding: '0.55rem 1.25rem', borderRadius: 9999,
              background: '#FFFFFF', border: '1px solid rgba(0, 122, 255, 0.3)',
              color: '#007AFF', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: '0.5rem', transition: 'all 0.15s ease',
              boxShadow: '0 2px 8px rgba(0, 122, 255, 0.08)'
            }}
          >
            <Download size={15} /> Download Template
          </button>
        </div>
      </div>

      <FileDropZone file={file} onFileSelected={handleFileSelect}
        hint="Must contain all 15 required customer profile columns. Each Account No must be a unique 10-digit number." />

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', justifyContent: 'flex-end' }}>
        {file && !preview && (
          <button className="btn" onClick={handleMasterPreview} disabled={uploading}
            style={{ background: '#007AFF', color: 'white', fontWeight: 700, padding: '0.65rem 2rem', borderRadius: 9999, display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', border: 'none', boxShadow: '0 4px 14px rgba(0, 122, 255, 0.25)' }}>
            {uploading ? <><Loader size={15} className="animate-spin" /> Analysing…</> : <><Eye size={15} /> Preview Data</>}
          </button>
        )}
        {preview && (
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            {((preview.errorCount || 0) > 0 && (preview.duplicateCount || 0) === 0 && !preview.globalErrors?.length) && (
              <span style={{ color: '#f59e0b', fontSize: '0.82rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <AlertTriangle size={14} /> {preview.errorCount} record(s) have unresolved errors — they will remain in Pending status and can be corrected later.
              </span>
            )}
            {((preview.duplicateCount || 0) > 0 || preview.globalErrors?.length > 0) && (
              <span style={{ color: '#ef4444', fontSize: '0.82rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <XCircle size={14} /> {preview.globalErrors?.length ? 'Schema errors detected — please fix the Excel file.' : 'Duplicate Account Numbers must be resolved before proceeding.'}
              </span>
            )}
            <button className="btn" onClick={handleMasterApprove} disabled={approving || (preview.duplicateCount || 0) > 0 || (preview.globalErrors?.length || 0) > 0}
              style={{
                background: ((preview.duplicateCount || 0) > 0 || (preview.globalErrors?.length || 0) > 0) ? '#F1F5F9' : 'linear-gradient(135deg,#10b981,#059669)',
                color: ((preview.duplicateCount || 0) > 0 || (preview.globalErrors?.length || 0) > 0) ? 'var(--text-secondary)' : 'white',
                fontWeight: 600,
                padding: '0.6rem 1.75rem',
                borderRadius: 10,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                cursor: ((preview.duplicateCount || 0) > 0 || (preview.globalErrors?.length || 0) > 0) ? 'not-allowed' : 'pointer',
                border: 'none',
                opacity: ((preview.duplicateCount || 0) > 0 || (preview.globalErrors?.length || 0) > 0) ? 0.6 : 1
              }}>
              {approving ? <><Loader size={15} className="animate-spin" /> Importing…</> : <><Check size={15} /> {isAdmin ? 'Approve & Import' : 'Save Master Data & Proceed to Step 2'}</>}
            </button>
          </div>
        )}
      </div>

      {/* Preview section */}
      {preview && (
        <div style={{ marginTop: '1.5rem' }}>
          {preview.globalErrors?.length > 0 && (
            <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 10, padding: '1rem', marginBottom: '1rem' }}>
              <div style={{ color: '#ef4444', fontWeight: 600, marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}><XCircle size={15} /> Schema Errors</div>
              <ul style={{ margin: 0, paddingLeft: '1.25rem', color: '#ef4444', fontSize: '0.82rem', lineHeight: 1.8 }}>
                {preview.globalErrors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Row Preview</div>
          </div>
          <MasterDataTable rows={preview.rows || []} filterErrors={filterErrors} onCorrectRow={handleCorrectRow} onDeleteRows={handleDeleteRows} onKeepDuplicate={handleKeepDuplicate} />

          {/* Deleted Records Audit Log */}
          {renderRejectedRecordsSection(1)}
        </div>
      )}
    </div>
  );

  const renderStep2 = () => (
    <div>
      {session && (
        <div style={{ background: 'rgba(16,185,129,0.07)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <CheckCircle size={17} color="#10b981" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
            <strong style={{ color: '#0F172A' }}>Step 1 Complete — {session.masterCustomerCount} customers imported.</strong>
            <br />
            Now upload the <strong style={{ color: '#10b981' }}>CEB Assist Sheet</strong>. Required columns: <span style={{ color: '#10b981' }}>Account No, Prv. Rdg. Date, Crnt. Rdg. Date</span>
          </div>
        </div>
      )}

      <div style={{ background: '#EFF6FF', border: '1px solid #DBEAFE', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <Info size={18} color="#2563EB" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.84rem', color: '#1E3A8A', lineHeight: 1.6 }}>
            <strong style={{ color: '#1E40AF', fontSize: '0.9rem' }}>CEB Assist Sheet</strong>
            <br />
            This sheet adds <strong>Previous Reading Date</strong> and <strong>Current Reading Date</strong> to each customer record, matched by Account No.
          </div>
        </div>
      </div>

      <FileDropZone file={file} onFileSelected={handleFileSelect} requiredColumns={3}
        hint="Requires columns: Account No, Prv. Rdg. Date (or Previous Reading Date), Crnt. Rdg. Date (or Current Reading Date)" />

      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', justifyContent: 'flex-end' }}>
        {file && !preview && (
          <button className="btn" onClick={handleCebPreview} disabled={uploading}
            style={{ background: 'linear-gradient(135deg,#6366f1,#4f46e5)', color: 'white', fontWeight: 600, padding: '0.6rem 1.75rem', borderRadius: 10, display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', border: 'none' }}>
            {uploading ? <><Loader size={15} className="animate-spin" /> Analysing…</> : <><Eye size={15} /> Preview Data</>}
          </button>
        )}
        {preview && (
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            {((preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0) && (
              <span style={{ color: '#ef4444', fontSize: '0.82rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <XCircle size={14} /> Please resolve or delete all validation errors/duplicates before submitting.
              </span>
            )}
            <button className="btn" onClick={handleCebApprove} disabled={approving || (preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0}
              style={{
                background: ((preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0) ? '#F1F5F9' : 'linear-gradient(135deg,#10b981,#059669)',
                color: ((preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0) ? 'var(--text-secondary)' : 'white',
                fontWeight: 600,
                padding: '0.6rem 1.75rem',
                borderRadius: 10,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                cursor: ((preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0) ? 'not-allowed' : 'pointer',
                border: 'none',
                opacity: ((preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0) ? 0.6 : 1
              }}>
              {approving ? <><Loader size={15} className="animate-spin" /> Merging…</> : <><Check size={15} /> {isAdmin ? 'Approve & Merge' : 'Save CEB Assist & Proceed to Step 3'}</>}
            </button>
          </div>
        )}
      </div>

      {preview && (
        <div style={{ marginTop: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Row Preview</div>
          </div>
          <CebAssistTable rows={preview.rows || []} filterErrors={filterErrors} onCorrectRow={handleCorrectRow} onDeleteRows={handleDeleteRows} onKeepDuplicate={handleKeepDuplicate} />

          {/* Deleted Records Audit Log */}
          {renderRejectedRecordsSection(2)}
        </div>
      )}
    </div>
  );

  const renderStep3 = () => (
    <div>
      {session && (
        <div style={{ background: 'rgba(16,185,129,0.07)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <CheckCircle size={17} color="#10b981" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
            <strong style={{ color: '#0F172A' }}>Steps 1 &amp; 2 Complete</strong> — {session.masterCustomerCount} customers imported, {session.cebAssistCount ?? '?'} reading dates merged.
            <br />
            Now upload the <strong style={{ color: '#f59e0b' }}>NGEN Sheet</strong> to complete the import.
          </div>
        </div>
      )}

      <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <Info size={18} color="#D97706" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.84rem', color: '#92400E', lineHeight: 1.6 }}>
            <strong style={{ color: '#78350F', fontSize: '0.9rem' }}>NGEN Sheet</strong>
            <br />
            Required columns (11): <span style={{ fontWeight: 600 }}>Account No, Net Type, kWh Import, kWh Export, kWh Unit Sales, Unit Rate, Retention Money, Bill Outstanding Set Off, kWh Sales Amount, Payment Settled, Outstanding Balance</span>
            <br />
            Values are read <em>directly from the uploaded Excel file</em> and displayed exactly as they appear.
          </div>
        </div>
      </div>

      <FileDropZone file={file} onFileSelected={handleFileSelect} requiredColumns={11}
        hint="Requires: Account No, Net Type, kWh Import, kWh Export, kWh Unit Sales, Unit Rate, Retention Money, Bill Outstanding Set Off, kWh Sales Amount, Payment Settled, Outstanding Balance" />

      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', justifyContent: 'flex-end' }}>
        {file && !preview && (
          <button className="btn" onClick={handleNgenPreview} disabled={uploading}
            style={{ background: 'linear-gradient(135deg,#6366f1,#4f46e5)', color: 'white', fontWeight: 600, padding: '0.6rem 1.75rem', borderRadius: 10, display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', border: 'none' }}>
            {uploading ? <><Loader size={15} className="animate-spin" /> Analysing…</> : <><Eye size={15} /> Preview</>}
          </button>
        )}
        {preview && (
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            {((preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0) && (
              <span style={{ color: '#f59e0b', fontSize: '0.82rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <AlertTriangle size={14} /> Unresolved errors/duplicate records will be kept in Pending status and remain reviewable — you can still proceed.
              </span>
            )}
            <button className="btn" onClick={handleNgenApprove} disabled={approving}
              style={{
                background: isAdmin ? 'linear-gradient(135deg,#f59e0b,#d97706)' : 'linear-gradient(135deg,#10b981,#059669)',
                color: 'white',
                fontWeight: 600,
                padding: '0.6rem 1.75rem',
                borderRadius: 10,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                cursor: 'pointer',
                border: 'none',
                opacity: 1
              }}>
              {approving ? (
                <><Loader size={15} className="animate-spin" /> {isAdmin ? 'Submitting…' : 'Saving…'}</>
              ) : (
                <>
                  {isAdmin ? <Zap size={15} /> : <Check size={15} />}
                  {isAdmin ? 'Approve & Finalize' : 'Save NGEN & Proceed to Step 4'}
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {preview && (
        <div style={{ marginTop: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>NGEN Preview</div>
          </div>
          <NgenTable rows={preview.rows || []} filterErrors={filterErrors} onCorrectRow={handleCorrectRow} onDeleteRows={handleDeleteRows} onKeepDuplicate={handleKeepDuplicate} />

          {/* Deleted Records Audit Log */}
          {renderRejectedRecordsSection(3)}
        </div>
      )}
    </div>
  );

  const renderStep4 = () => (
    <div>
      {session && (
        <div style={{ background: 'rgba(16,185,129,0.07)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <CheckCircle size={17} color="#10b981" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
            <strong style={{ color: '#0F172A' }}>Steps 1, 2 &amp; 3 Complete</strong> — {session.masterCustomerCount} customers profile, {session.cebAssistCount ?? '?'} reading dates merged, {session.ngenCount ?? '?'} NGEN billing details merged.
            <br />
            Now upload the final <strong style={{ color: '#f59e0b' }}>NPAY Sheet</strong> to complete the multi-file import.
          </div>
        </div>
      )}

      <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <Info size={18} color="#D97706" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.84rem', color: '#92400E', lineHeight: 1.6 }}>
            <strong style={{ color: '#78350F', fontSize: '0.9rem' }}>NPAY Sheet Upload</strong>
            <br />
            Required columns (7): <span style={{ fontWeight: 600 }}>Account No, Net Type, Name, Energy Purchase, Bill Set Off, Retention Money, Payment</span>.
            <br />
            Values are read <em>directly from the uploaded Excel file</em> and displayed exactly as they appear.
          </div>
        </div>
      </div>

      <FileDropZone file={file} onFileSelected={handleFileSelect} requiredColumns={6}
        hint="Requires: Account No, Net Type, Name, Energy Purchase, Bill Set Off, Retention Money, Payment" />

      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', justifyContent: 'flex-end' }}>
        {file && !preview && (
          <button className="btn" onClick={handleNpayPreview} disabled={uploading}
            style={{ background: 'linear-gradient(135deg,#6366f1,#4f46e5)', color: 'white', fontWeight: 600, padding: '0.6rem 1.75rem', borderRadius: 10, display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', border: 'none' }}>
            {uploading ? <><Loader size={15} className="animate-spin" /> Analysing…</> : <><Eye size={15} /> Preview</>}
          </button>
        )}
        {preview && (
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            {((preview.errorCount || 0) > 0 || (preview.duplicateCount || 0) > 0) && (
              <span style={{ color: '#f59e0b', fontSize: '0.82rem', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <AlertTriangle size={14} /> Unresolved errors/duplicate records will be kept in Pending status and remain reviewable — you can still proceed.
              </span>
            )}
            <button className="btn" onClick={handleNpayApprove} disabled={approving}
              style={{
                background: 'linear-gradient(135deg,#f59e0b,#d97706)',
                color: 'white',
                fontWeight: 600,
                padding: '0.6rem 1.75rem',
                borderRadius: 10,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                cursor: 'pointer',
                border: 'none',
                opacity: 1
              }}>
              {approving ? <><Loader size={15} className="animate-spin" /> Submitting…</> : <><Zap size={15} /> Approve NPAY & Generate Main Dataset</>}
            </button>
          </div>
        )}
      </div>

      {preview && (
        <div style={{ marginTop: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Row Preview</div>
          </div>
          <NpayTable rows={preview.rows || []} filterErrors={filterErrors} onCorrectRow={handleCorrectRow} onDeleteRows={handleDeleteRows} onKeepDuplicate={handleKeepDuplicate} />

          {/* Deleted Records Audit Log */}
          {renderRejectedRecordsSection(4)}
        </div>
      )}
    </div>
  );

  // ── Step 5: Main Dataset ──────────────────────────────────────────────
  const renderStep5 = () => {
    if (mainDatasetLoading) {
      return <div style={{ textAlign: 'center', padding: '3rem', color: '#64748B' }}><Loader size={28} className="animate-spin" /><div style={{ marginTop: '0.75rem' }}>Generating Main Dataset...</div></div>;
    }
    if (!mainDataset) {
      return (
        <div style={{ textAlign: 'center', padding: '3rem' }}>
          <Layers size={40} style={{ opacity: 0.4, marginBottom: '0.75rem', color: '#6366f1' }} />
          <div style={{ color: '#475569', marginBottom: '1rem' }}>Main Dataset has not been generated yet.</div>
          <button onClick={() => loadMainDataset()} style={{ background: 'linear-gradient(135deg,#6366f1,#4f46e5)', color: 'white', fontWeight: 600, padding: '0.6rem 1.5rem', borderRadius: 10, border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            <RefreshCw size={15} /> Generate Main Dataset
          </button>
        </div>
      );
    }
    const { rows, errorCount, warningCount, validCount, rejectedCount } = mainDataset;
    // Only real ERRORS block approval; duplicates, warnings and auto-rejected records do not.
    const hasErrors = (errorCount || 0) > 0;

    // ── Duplicate folding (display-only) ──────────────────────────────────────
    // Every duplicate source record (isDuplicateEntry) is grouped under its single merged "main"
    // record by Account No, so the Main Dataset shows exactly ONE row per account. Duplicates are
    // valid records — they are surfaced on demand inside the main row's expandable "Duplicate
    // Details" panel and never block approval. No merge/validation/approval logic is changed.
    const dupEntriesByAcc = {};
    (rows || []).forEach(r => {
      if (r.isDuplicateEntry) {
        const acc = String(r.accountNo ?? '—');
        (dupEntriesByAcc[acc] = dupEntriesByAcc[acc] || []).push(r);
      }
    });
    const dupCountFor = (row) => (dupEntriesByAcc[String(row.accountNo ?? '—')] || []).length;
    const rowHasDuplicates = (row) => !row.isDuplicateEntry && dupCountFor(row) > 0;
    const isMultiplePayment = (r) => r.status === 'MULTIPLE_PAYMENT' || r.isMultiplePayment === true;
    const isDupEntry = (r) => !isMultiplePayment(r) && (r.status === 'DUPLICATE' || r.isDuplicateEntry === true);

    // Main records = merged primary + rejected rows only (never the review-only duplicate entries).
    const mainRecords = (rows || []).filter(r => !r.isDuplicateEntry);
    const mainRecordCount = mainRecords.length;
    const duplicateRecordCount = (rows || []).filter(r => r.isDuplicateEntry).length + mainRecords.filter(rowHasDuplicates).length;
    const multiplePaymentRecordCount = mainRecords.filter(isMultiplePayment).length;

    const searchedMainRecords = mainRecords.filter(r => {
      if (!mainSearchText || mainSearchText.trim() === '') return true;
      const q = mainSearchText.trim().toLowerCase();
      const acc = String(r.accountNo || '').toLowerCase();
      const name = String(r.customerName || r.cebName || r.npayName || '').toLowerCase();
      const ref = String(r.refNo || '').toLowerCase();
      return acc.includes(q) || name.includes(q) || ref.includes(q);
    });

    const filteredRows = searchedMainRecords.filter(r => {
      if (mainDatasetFilter === 'ALL') return true;
      if (mainDatasetFilter === 'VALID') return r.status === 'VALID' || isMultiplePayment(r);
      if (mainDatasetFilter === 'MULTIPLE_PAYMENT') return isMultiplePayment(r);
      if (mainDatasetFilter === 'ERROR') return r.status === 'ERROR';
      if (mainDatasetFilter === 'WARNING') return r.status === 'WARNING';
      if (mainDatasetFilter === 'DUPLICATE') return rowHasDuplicates(r) || isDupEntry(r);
      if (mainDatasetFilter === 'REJECTED') return r.status === 'REJECTED';
      return true;
    });
    const fmtLKR = (v) => (v == null ? '—' : `LKR ${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    const srcTag = (label) => <span style={{ fontSize: '0.56rem', color: '#64748B', marginLeft: 4, letterSpacing: '0.02em' }}>{label}</span>;
    const mismatchBadge = <span style={{ fontSize: '0.56rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245,158,11,0.15)', padding: '0 4px', borderRadius: 4, alignSelf: 'flex-start', marginTop: 2 }}>MISMATCH</span>;
    const renderMergedNum = (m) => {
      if (!m || m.source === 'NONE') return <span style={{ color: '#ef4444', fontStyle: 'italic', fontSize: '0.72rem' }}>Missing</span>;
      if (m.mismatch) return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1, fontFamily: 'monospace' }}>
          <span style={{ color: '#f59e0b', fontSize: '0.72rem' }}>NGEN: {fmtLKR(m.ngen)}</span>
          <span style={{ color: '#f59e0b', fontSize: '0.72rem' }}>NPAY: {fmtLKR(m.npay)}</span>
          {mismatchBadge}
        </div>
      );
      const val = m.display != null ? m.display : (m.ngen != null ? m.ngen : m.npay);
      return <span style={{ fontFamily: 'monospace' }}>{fmtLKR(val)}{srcTag(m.source === 'BOTH' ? 'NGEN / NPAY' : m.source)}</span>;
    };
    const renderMergedType = (m) => {
      if (!m || m.source === 'NONE') return <span style={{ color: '#ef4444', fontStyle: 'italic', fontSize: '0.72rem' }}>Missing</span>;
      if (m.mismatch) return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ color: '#f59e0b', fontSize: '0.72rem' }}>NGEN: {m.ngen || '—'}</span>
          <span style={{ color: '#f59e0b', fontSize: '0.72rem' }}>NPAY: {m.npay || '—'}</span>
          {mismatchBadge}
        </div>
      );
      const val = m.display || m.ngen || m.npay;
      return <span>{val}{srcTag(m.source === 'BOTH' ? 'NGEN / NPAY' : m.source)}</span>;
    };
    const renderPlain = (v, optional = false) => (v == null || String(v).trim() === ''
      ? (optional
        ? <span style={{ color: '#94a3b8', fontSize: '0.72rem' }}>— (No CEB)</span>
        : <span style={{ color: '#ef4444', fontStyle: 'italic', fontSize: '0.72rem' }}>Missing</span>)
      : v);

    // ── Duplicate Details panel (display-only) ────────────────────────────────
    // Rendered inside a main record's expanded row. Lists the account's duplicate source records,
    // hiding fields identical across them and surfacing only the differing ones, with Edit /
    // Delete / Keep-Preferred actions. If every occurrence is identical it collapses to a single
    // summarized view. Reuses existing correction/revalidate handlers only.
    const dupNorm = (v) => (v == null || String(v).trim() === '') ? '∅' : String(v).trim();
    const dupMergedRaw = (m) => {
      if (!m || m.source === 'NONE') return null;
      if (m.mismatch) return `NGEN:${m.ngen}|NPAY:${m.npay}`;
      return String(m.display != null ? m.display : (m.ngen != null ? m.ngen : m.npay));
    };
    const dupFieldDefs = [
      {
        key: 'sourceFile', label: 'Source', raw: r => dupNorm(r.sourceFile) + (r.sourceRowNum != null ? `#${r.sourceRowNum}` : ''),
        render: r => r.sourceFile ? <span>{r.sourceFile}{r.sourceRowNum != null ? ` · row ${r.sourceRowNum}` : ''}</span> : '—'
      },
      { key: 'prevReadingDate', label: 'Prev Reading', raw: r => dupNorm(r.prevReadingDate), render: r => renderPlain(r.prevReadingDate, r.hasCeb === false && Boolean(r.hasNgen && r.hasNpay)) },
      { key: 'currReadingDate', label: 'Curr Reading', raw: r => dupNorm(r.currReadingDate), render: r => renderPlain(r.currReadingDate, r.hasCeb === false && Boolean(r.hasNgen && r.hasNpay)) },
      { key: 'netType', label: 'Net Type', raw: r => dupNorm(r.ngenNetType ?? r.npayNetType ?? (r.mergedNetType && r.mergedNetType.display)), render: r => renderMergedType(r.mergedNetType) },
      { key: 'kwhImport', label: 'kWh Import', raw: r => dupNorm(r.kwhImport), render: r => r.kwhImport ?? '—' },
      { key: 'kwhExport', label: 'kWh Export', raw: r => dupNorm(r.kwhExport), render: r => r.kwhExport ?? '—' },
      { key: 'kwhSales', label: 'kWh Sales', raw: r => dupNorm(r.kwhSales), render: r => r.kwhSales ?? '—' },
      { key: 'unitRate', label: 'Unit Rate', raw: r => dupNorm(r.ngenUnitRate ?? r.unitRate), render: r => r.ngenUnitRate ?? r.unitRate ?? '—' },
      { key: 'energyPurchase', label: 'Energy Purchase', raw: r => dupNorm(dupMergedRaw(r.mergedEnergyPurchase)), render: r => renderMergedNum(r.mergedEnergyPurchase) },
      { key: 'billSetOff', label: 'Bill Set Off', raw: r => dupNorm(dupMergedRaw(r.mergedBillSetOff)), render: r => renderMergedNum(r.mergedBillSetOff) },
      { key: 'retentionMoney', label: 'Retention', raw: r => dupNorm(dupMergedRaw(r.mergedRetentionMoney)), render: r => renderMergedNum(r.mergedRetentionMoney) },
      { key: 'payment', label: 'Payment', raw: r => dupNorm(dupMergedRaw(r.mergedPayment)), render: r => renderMergedNum(r.mergedPayment) },
    ];
    const dupTh = { padding: '0.5rem 0.65rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.66rem', textTransform: 'uppercase', whiteSpace: 'nowrap' };
    const dupThDiff = { ...dupTh, color: '#f59e0b' };
    const dupBtn = (bg, bd, col) => ({ padding: '0.22rem 0.5rem', background: bg, border: `1px solid ${bd}`, color: col, borderRadius: 5, fontSize: '0.68rem', cursor: mainRevalidating ? 'not-allowed' : 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem', opacity: mainRevalidating ? 0.6 : 1 });
    const renderDuplicateDetails = (primaryRow, members) => {
      const differing = dupFieldDefs.filter(f => new Set(members.map(f.raw)).size > 1);
      const identical = dupFieldDefs.filter(f => new Set(members.map(f.raw)).size === 1);
      const allIdentical = differing.length === 0;
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.25rem', paddingTop: '0.6rem', borderTop: '1px dashed rgba(236,72,153,0.3)' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#ec4899', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <AlertTriangle size={13} /> Duplicate Details — {members.length} source record(s) for Account No {primaryRow.accountNo}
          </div>
          {allIdentical ? (
            <>
              <div style={{ fontSize: '0.75rem', color: '#475569', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <Info size={13} color="#ec4899" /> All {members.length} duplicate records are identical (aside from repeated monthly/payment entries). One summarized record is kept in the Main Dataset.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem' }}>
                {dupFieldDefs.map(f => (
                  <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                    <span style={{ fontSize: '0.6rem', color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em' }}>{f.label}</span>
                    <span style={{ fontSize: '0.78rem' }}>{f.render(members[0])}</span>
                  </div>
                ))}
              </div>
              <div>
                <button onClick={() => handleKeepPreferredDuplicate(members, members[0])} disabled={mainRevalidating}
                  style={dupBtn('rgba(16,185,129,0.15)', 'rgba(16,185,129,0.3)', '#10b981')}>
                  <Check size={12} /> Keep One & Remove {members.length - 1} Duplicate(s)
                </button>
              </div>
            </>
          ) : (
            <>
              {identical.length > 0 && (
                <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  <strong style={{ color: '#475569' }}>Identical across all records (hidden):</strong> {identical.map(f => f.label).join(', ')}
                </div>
              )}
              <div style={{ overflowX: 'auto', borderRadius: 10, border: '1px solid rgba(255,255,255,0.06)' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                      <th style={dupTh}>Record</th>
                      {differing.map(f => (<th key={f.key} style={dupThDiff}>{f.label}</th>))}
                      <th style={dupTh}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m, mi) => (
                      <tr key={m.rowNum ?? mi} style={{ borderBottom: '1px solid #E2E8F0', background: mi % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                        <td style={{ padding: '0.45rem 0.65rem', whiteSpace: 'nowrap', color: '#64748B', fontFamily: 'monospace' }}>#{mi + 1}{m.sourceFile ? ` · ${m.sourceFile}` : ''}</td>
                        {differing.map(f => (<td key={f.key} style={{ padding: '0.45rem 0.65rem', whiteSpace: 'nowrap' }}>{f.render(m)}</td>))}
                        <td style={{ padding: '0.45rem 0.65rem', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <button onClick={() => handleMainEditRow(m)} disabled={mainRevalidating} title="Edit this duplicate source record"
                              style={dupBtn('rgba(99,102,241,0.15)', 'rgba(99,102,241,0.3)', '#818cf8')}>
                              <Pencil size={11} /> Edit
                            </button>
                            <button onClick={() => handleKeepPreferredDuplicate(members, m)} disabled={mainRevalidating} title="Keep this record, remove the other duplicates"
                              style={dupBtn('rgba(16,185,129,0.15)', 'rgba(16,185,129,0.3)', '#10b981')}>
                              <Check size={11} /> Keep
                            </button>
                            <button onClick={() => handleMainDeleteRow(m)} disabled={mainRevalidating} title="Delete this duplicate record"
                              style={dupBtn('rgba(239,68,68,0.12)', 'rgba(239,68,68,0.3)', '#f87171')}>
                              <Trash2 size={11} /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      );
    };
    return (
      <div>
        <div style={{ background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.2)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <Layers size={17} color="#6366f1" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
            <strong style={{ color: 'white' }}>Step 5 — Main Dataset (Merged CEB Assist + NGEN + NPAY)</strong>
            <br />
            All three files have been merged by Account Number. Cross-file validations have been applied.
            Review the merged records below, then approve to proceed to Master Data comparison.
          </div>
        </div>

        {/* Action buttons (top — matches the layout used in Steps 1–4) */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <button onClick={() => loadMainDataset()} style={{ background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569', borderRadius: 10, padding: '0.55rem 1.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button onClick={handleMainRevalidate} disabled={mainRevalidating}
            style={{ background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.3)', color: '#818cf8', borderRadius: 10, padding: '0.55rem 1.25rem', cursor: mainRevalidating ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', fontWeight: 600, opacity: mainRevalidating ? 0.6 : 1 }}>
            {mainRevalidating ? <><Loader size={14} className="animate-spin" /> Revalidating...</> : <><RefreshCw size={14} /> Revalidate</>}
          </button>
          <button onClick={handleApproveMainDataset} disabled={approving || hasErrors}
            style={{
              background: hasErrors ? '#F1F5F9' : 'linear-gradient(135deg,#10b981,#059669)',
              color: hasErrors ? 'var(--text-muted)' : 'white',
              fontWeight: 600, padding: '0.6rem 1.75rem', borderRadius: 10, border: 'none',
              cursor: hasErrors ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem',
              opacity: hasErrors ? 0.6 : 1
            }}>
            {approving ? <><Loader size={15} className="animate-spin" /> Approving...</> : <><CheckCircle size={15} /> Approve Main Dataset & Compare Master Data</>}
          </button>
        </div>

        {(rejectedCount || 0) > 0 && (
          <div style={{ background: 'rgba(244,63,94,0.08)', border: '1px solid rgba(244,63,94,0.25)', borderRadius: 10, padding: '0.7rem 1rem', marginBottom: '1rem', display: 'flex', gap: '0.6rem', alignItems: 'flex-start', fontSize: '0.78rem', color: '#475569' }}>
            <XCircle size={15} color="#f43f5e" style={{ marginTop: 1, flexShrink: 0 }} />
            <div><strong style={{ color: '#f43f5e' }}>{rejectedCount} rejected record(s) excluded.</strong> Accounts missing billing records or having a payment amount of 0.00 are moved to the <strong>Rejected</strong> list and excluded from the Main Dataset. They are shown here for review only and are not imported. Duplicate records are not affected.</div>
          </div>
        )}

        <SearchBar
          value={mainSearchText}
          onChange={setMainSearchText}
          count={searchedMainRecords.length}
          totalCount={mainRecordCount}
          onToggleFilters={() => setShowMainFilters(!showMainFilters)}
          showFilters={showMainFilters}
        />

        {/* Filter tabs */}
        {showMainFilters && (
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            {[
              { key: 'ALL', label: 'All Records', count: mainRecordCount || 0, color: '#475569' },
              { key: 'VALID', label: 'Valid', count: validCount || 0, color: '#10b981' },
              { key: 'MULTIPLE_PAYMENT', label: 'Multiple Payments', count: multiplePaymentRecordCount, color: '#818cf8' },
              { key: 'ERROR', label: 'Errors', count: errorCount || 0, color: '#ef4444' },
              { key: 'WARNING', label: 'Warnings', count: warningCount || 0, color: '#f59e0b' },
              { key: 'DUPLICATE', label: 'Duplicate Records', count: duplicateRecordCount || 0, color: '#ec4899' },
              { key: 'REJECTED', label: 'Rejected', count: rejectedCount || 0, color: '#f43f5e' },
            ].map(tab => (
              <button key={tab.key} type="button" onClick={() => setMainDatasetFilter(tab.key)}
                style={{
                  padding: '0.45rem 0.9rem', borderRadius: 8,
                  background: mainDatasetFilter === tab.key ? '#EFF6FF' : '#FFFFFF',
                  border: `1px solid ${mainDatasetFilter === tab.key ? '#BFDBFE' : 'var(--border)'}`,
                  color: mainDatasetFilter === tab.key ? '#1D4ED8' : 'var(--text-secondary)',
                  cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600,
                  display: 'flex', alignItems: 'center', gap: '0.4rem', transition: 'all 0.2s ease'
                }}>
                <span>{tab.label}</span>
                <span style={{
                  background: mainDatasetFilter === tab.key ? '#FFFFFF' : '#F1F5F9',
                  color: mainDatasetFilter === tab.key ? '#334155' : tab.color,
                  padding: '0.05rem 0.35rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700
                }}>{tab.count}</span>
              </button>
            ))}
          </div>
        )}

        {/* Consistency definition line */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem', color: '#64748B', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <strong>All Records ({mainRecordCount}):</strong> {validCount} Accepted Billing Records + {rejectedCount} Rejected Records (= CEB Assist Total Upload)
          </div>
          {mainDatasetFilter === 'REJECTED' && (
            <div style={{ color: '#E11D48', fontWeight: 600 }}>
              Showing {filteredRows.length} Rejected Record(s) (Excluded from import)
            </div>
          )}
        </div>

        {/* Note above the Rejected list */}
        {mainDatasetFilter === 'REJECTED' && (
          <div style={{ background: '#FFF1F2', border: '1px solid #FECDD3', borderRadius: 8, padding: '0.65rem 0.9rem', marginBottom: '1rem', display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.78rem', color: '#9F1239' }}>
            <XCircle size={15} style={{ flexShrink: 0, marginTop: 2, color: '#E11D48' }} />
            <div>
              <strong>Rejected Records Notice ({rejectedCount} accounts):</strong> These accounts either have no solar generation record in NGEN and/or payment settlement record in NPAY, or have a payment amount equal to 0.00. They are safely excluded from the final billing dataset and will NOT be committed into monthly directory snapshots.
            </div>
          </div>
        )}

        {(() => {
          const pagedMainRows = mainPageSize === 'ALL'
            ? filteredRows
            : filteredRows.slice((mainPage - 1) * mainPageSize, mainPage * mainPageSize);

          if (filteredRows.length === 0) {
            return (
              <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
                <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
                <div style={{ fontWeight: 600 }}>No visible records found for this filter.</div>
              </div>
            );
          }

          return (
            <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                    {['#', 'Account No', 'Name', 'Prev Reading', 'Curr Reading', 'Net Type', 'kWh Import', 'kWh Export', 'kWh Sales', 'Unit Rate', 'Energy Purchase', 'Bill Set Off', 'Retention Money', 'Payment', 'Status', 'Actions'].map(h => (
                      <th key={h} style={{ padding: '0.6rem 0.75rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.7rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedMainRows.map((row, i) => {
                    const rowIndex = (mainPage - 1) * (mainPageSize === 'ALL' ? 0 : mainPageSize) + i;
                    const rowKey = row.rowNum ?? row.accountNo ?? rowIndex;
                    const expanded = mainExpandedRow === rowKey;
                    const dupMembers = rowHasDuplicates(row) ? dupEntriesByAcc[String(row.accountNo ?? '—')] : null;
                    const hasDetail = (row.errors?.length || 0) + (row.warnings?.length || 0) + (row.missingFields?.length || 0) + (row.mismatchFields?.length || 0) > 0 || row.duplicateReason || row.multiplePaymentReason || row.rejectionReason || !!dupMembers;
                    const cebOptional = row.hasCeb === false && Boolean(row.hasNgen && row.hasNpay);
                    return (
                      <React.Fragment key={rowKey}>
                        <tr onClick={() => setMainExpandedRow(expanded ? null : rowKey)}
                          style={{ borderBottom: '1px solid #E2E8F0', cursor: 'pointer', borderLeft: row.status === 'REJECTED' ? '3px solid #f43f5e' : row.isDuplicateEntry ? '3px solid #ec4899' : row.isMultiplePayment ? '3px solid #818cf8' : row.isDuplicatePrimary ? '3px solid rgba(236,72,153,0.5)' : '3px solid transparent', background: expanded ? 'rgba(99,102,241,0.06)' : row.status === 'REJECTED' ? 'rgba(244,63,94,0.05)' : row.isDuplicateEntry ? 'rgba(236,72,153,0.05)' : rowIndex % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                          <td style={{ padding: '0.5rem 0.75rem', color: '#64748B', fontFamily: 'monospace' }}>{rowIndex + 1}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>
                          {row.accountNo || '—'}
                          {row.refNo && row.refNo !== '—' && (
                            <div style={{ fontSize: '0.66rem', color: '#64748B', fontWeight: 500 }}>
                              Ref: {row.refNo}
                            </div>
                          )}
                          {row.sourceFile && (
                            <div style={{ fontFamily: 'inherit', fontSize: '0.58rem', fontWeight: 600, color: '#ec4899', marginTop: 2, letterSpacing: '0.02em' }}>
                              {row.isDuplicateEntry ? '↳ ' : ''}{row.sourceFile}{row.sourceRowNum != null ? ` · row ${row.sourceRowNum}` : ''}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>{renderPlain(row.customerName || row.cebName || row.npayName)}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{renderPlain(row.prevReadingDate, cebOptional)}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{renderPlain(row.currReadingDate, cebOptional)}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{renderMergedType(row.mergedNetType)}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.kwhImport ?? <span style={{ color: '#ef4444', fontStyle: 'italic', fontSize: '0.72rem' }}>Missing</span>}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.kwhExport ?? <span style={{ color: '#ef4444', fontStyle: 'italic', fontSize: '0.72rem' }}>Missing</span>}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.kwhSales ?? <span style={{ color: '#ef4444', fontStyle: 'italic', fontSize: '0.72rem' }}>Missing</span>}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.ngenUnitRate ?? row.unitRate ?? <span style={{ color: '#ef4444', fontStyle: 'italic', fontSize: '0.72rem' }}>Missing</span>}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>{renderMergedNum(row.mergedEnergyPurchase)}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>{renderMergedNum(row.mergedBillSetOff)}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>{renderMergedNum(row.mergedRetentionMoney)}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>{renderMergedNum(row.mergedPayment)}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>
                          <span style={{
                            padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700,
                            background: row.status === 'VALID' ? 'rgba(16,185,129,0.15)' : row.status === 'MULTIPLE_PAYMENT' ? 'rgba(129,140,248,0.15)' : row.status === 'ERROR' ? 'rgba(239,68,68,0.15)' : row.status === 'REJECTED' ? 'rgba(244,63,94,0.15)' : row.status === 'DUPLICATE' ? 'rgba(236,72,153,0.15)' : 'rgba(245,158,11,0.15)',
                            color: row.status === 'VALID' ? '#10b981' : row.status === 'MULTIPLE_PAYMENT' ? '#818cf8' : row.status === 'ERROR' ? '#ef4444' : row.status === 'REJECTED' ? '#f43f5e' : row.status === 'DUPLICATE' ? '#ec4899' : '#f59e0b'
                          }}>{row.status === 'MULTIPLE_PAYMENT' ? 'Multiple Payment' : row.status === 'DUPLICATE' ? 'Duplicate Record' : row.status}</span>
                          {row.status === 'REJECTED' && row.rejectionReason && (
                            <div style={{ fontSize: '0.68rem', color: '#f43f5e', fontWeight: 600, marginTop: '0.2rem', whiteSpace: 'nowrap' }}>
                              {row.rejectionReason}
                            </div>
                          )}
                          {dupMembers && (
                            <span style={{
                              marginLeft: '0.35rem', padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700,
                              background: 'rgba(236,72,153,0.15)', color: '#ec4899', display: 'inline-flex', alignItems: 'center', gap: '0.25rem'
                            }}><Layers size={11} /> Duplicate (x{dupCountFor(row)})</span>
                          )}
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <button onClick={() => handleMainEditRow(row)} title="Edit merged record"
                              style={{ padding: '0.22rem 0.5rem', background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.3)', color: '#818cf8', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                              <Pencil size={11} /> Edit
                            </button>
                            <button onClick={() => handleMainDeleteRow(row)} title="Delete merged record"
                              style={{ padding: '0.22rem 0.5rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', borderRadius: 5, fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                              <Trash2 size={11} /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expanded && hasDetail && (
                        <tr style={{ background: 'rgba(99,102,241,0.04)' }}>
                          <td colSpan={16} style={{ padding: '0.75rem 1.25rem' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.75rem' }}>
                              {row.multiplePaymentReason && (
                                <div style={{ color: '#818cf8', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                  <Info size={12} /> <strong>Multiple Payment:</strong> {row.multiplePaymentReason}
                                </div>
                              )}
                              {row.rejectionReason && (
                                <div style={{ color: '#f43f5e', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                  <XCircle size={12} /> <strong>Rejected:</strong> {row.rejectionReason}
                                </div>
                              )}
                              {row.duplicateReason && (
                                <div style={{ color: '#ec4899', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                  <AlertTriangle size={12} /> <strong>Duplicate:</strong> {row.duplicateReason}
                                </div>
                              )}
                              {row.sourceFile && (
                                <div style={{ color: '#ec4899' }}>
                                  <strong>Source:</strong> {row.sourceFile}{row.sourceRowNum != null ? ` (row ${row.sourceRowNum})` : ''}{row.duplicateOccurrence ? ` — ${row.duplicateOccurrence}` : ''}
                                  {row.originalRowNum != null && !row.isOriginalDuplicate ? ` · original at row ${row.originalRowNum}` : ''}
                                </div>
                              )}
                              {row.errors?.length > 0 && (
                                <div style={{ color: '#ef4444' }}><strong>Errors:</strong> {row.errors.join('; ')}</div>
                              )}
                              {row.mismatchFields?.length > 0 && (
                                <div style={{ color: '#f59e0b' }}><strong>Mismatched fields:</strong> {row.mismatchFields.join(', ')}</div>
                              )}
                              {row.missingFields?.length > 0 && (
                                <div style={{ color: '#ef4444' }}><strong>Missing values:</strong> {row.missingFields.join(', ')}</div>
                              )}
                              {row.warnings?.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                                  <strong style={{ color: '#475569' }}>All warnings:</strong>
                                  {row.warnings.map((w, wi) => (
                                    <div key={wi} style={{ color: '#f59e0b', display: 'flex', gap: '0.3rem', alignItems: 'flex-start' }}>
                                      <AlertTriangle size={11} style={{ flexShrink: 0, marginTop: 2 }} /> {w}
                                    </div>
                                  ))}
                                </div>
                              )}
                              {dupMembers && renderDuplicateDetails(row, dupMembers)}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            <TablePagination
              currentPage={mainPage}
              pageSize={mainPageSize}
              totalItems={filteredRows.length}
              onPageChange={setMainPage}
              onPageSizeChange={setMainPageSize}
            />
          </div>
          );
        })()}

        {/* ── Edit merged record modal ── */}
        {editingMainRow && (() => {
          const ef = editingMainFields;
          const setF = (k, v) => setEditingMainFields(prev => ({ ...prev, [k]: v }));
          const fieldInput = (label, key, type = 'text') => (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <label style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.02em' }}>{label}</label>
              <input type={type} value={ef[key] ?? ''} onChange={e => setF(key, e.target.value)}
                style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: 7, padding: '0.45rem 0.6rem', color: '#0F172A', fontSize: '0.8rem', fontFamily: type === 'number' ? 'monospace' : 'inherit' }} />
            </div>
          );
          const groupHeader = (label, color) => (
            <div style={{ gridColumn: '1 / -1', fontSize: '0.72rem', fontWeight: 700, color, textTransform: 'uppercase', letterSpacing: '0.03em', marginTop: '0.35rem', borderBottom: `1px solid ${color}33`, paddingBottom: '0.3rem' }}>{label}</div>
          );
          return (
            <div onClick={() => setEditingMainRow(null)}
              style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1.5rem' }}>
              <div onClick={e => e.stopPropagation()}
                style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)', borderRadius: 24, width: 'min(760px, 100%)', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.22)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1.25rem 1.5rem', borderBottom: '1px solid rgba(226, 232, 240, 0.8)', position: 'sticky', top: 0, background: '#FFFFFF', zIndex: 1 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#0F172A' }}><Pencil size={16} color="#007AFF" /> Edit Merged Record</div>
                    <div style={{ fontSize: '0.75rem', color: '#64748B', marginTop: '0.2rem', fontFamily: 'monospace' }}>Account No: {editingMainRow.accountNo || '—'}</div>
                  </div>
                  <button onClick={() => setEditingMainRow(null)} title="Cancel"
                    style={{ background: '#F8FAFC', border: '1px solid rgba(226, 232, 240, 0.9)', color: '#64748B', width: 34, height: 34, borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <X size={16} />
                  </button>
                </div>
                <div style={{ padding: '1.25rem 1.4rem', fontSize: '0.75rem', color: '#64748B', lineHeight: 1.6 }}>
                  Edit values below to reconcile mismatches or fill missing data. Underlying CEB Assist, NGEN and NPAY source records are <strong style={{ color: '#475569' }}>not modified</strong> — changes only apply to this merged row.
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.9rem', padding: '0 1.4rem 1.25rem' }}>
                  {groupHeader('CEB Assist', '#10b981')}
                  {fieldInput('Previous Reading Date', 'prevReadingDate')}
                  {fieldInput('Current Reading Date', 'currReadingDate')}

                  {groupHeader('NGEN', '#6366f1')}
                  {fieldInput('Net Type', 'ngenNetType')}
                  {fieldInput('kWh Import', 'kwhImport', 'number')}
                  {fieldInput('kWh Export', 'kwhExport', 'number')}
                  {fieldInput('kWh Unit Sales', 'kwhSales', 'number')}
                  {fieldInput('Unit Rate', 'ngenUnitRate', 'number')}
                  {fieldInput('kWh Sales Amount', 'salesAmount', 'number')}
                  {fieldInput('Bill Outstanding Set Off', 'ngenBillSetOff', 'number')}
                  {fieldInput('Retention Money', 'ngenRetentionMoney', 'number')}
                  {fieldInput('Payment Settled', 'paymentSettled', 'number')}

                  {groupHeader('NPAY', '#f59e0b')}
                  {fieldInput('Name', 'npayName')}
                  {fieldInput('Net Type', 'npayNetType')}
                  {fieldInput('Energy Purchase', 'npayEnergyPurchase', 'number')}
                  {fieldInput('Bill Set Off', 'npayBillSetOff', 'number')}
                  {fieldInput('Retention Money', 'npayRetentionMoney', 'number')}
                  {fieldInput('Payment', 'npayPayment', 'number')}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', padding: '1.1rem 1.5rem', borderTop: '1px solid rgba(226, 232, 240, 0.8)', position: 'sticky', bottom: 0, background: '#F8FAFC' }}>
                  <button onClick={() => setEditingMainRow(null)}
                    style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.9)', color: '#475569', borderRadius: 9999, padding: '0.55rem 1.35rem', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600, boxShadow: '0 1px 2px rgba(0,0,0,0.03)' }}>
                    Cancel
                  </button>
                  <button onClick={handleSaveMainCorrection} disabled={mainRevalidating}
                    style={{ background: '#007AFF', color: 'white', fontWeight: 700, padding: '0.55rem 1.5rem', borderRadius: 9999, border: 'none', cursor: mainRevalidating ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem', boxShadow: '0 4px 14px rgba(0, 122, 255, 0.25)', opacity: mainRevalidating ? 0.6 : 1 }}>
                    {mainRevalidating ? <><Loader size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save & Revalidate</>}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    );
  };

  // ── Step 6: Master Data Comparison ──────────────────────────────────────
  const renderStep6 = () => {
    if (masterComparisonLoading) {
      return <div style={{ textAlign: 'center', padding: '3rem', color: '#64748B' }}><Loader size={28} className="animate-spin" /><div style={{ marginTop: '0.75rem' }}>Comparing with Master Data...</div></div>;
    }
    if (!masterComparison) {
      return (
        <div style={{ textAlign: 'center', padding: '3rem' }}>
          <User size={40} style={{ opacity: 0.4, marginBottom: '0.75rem', color: '#6366f1' }} />
          <div style={{ color: '#475569', marginBottom: '1rem' }}>Master Data comparison has not been run yet.</div>
          <button onClick={() => loadMasterComparison()} style={{ background: 'linear-gradient(135deg,#6366f1,#4f46e5)', color: 'white', fontWeight: 600, padding: '0.6rem 1.5rem', borderRadius: 10, border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            <RefreshCw size={15} /> Run Master Data Comparison
          </button>
        </div>
      );
    }
    const { rows, totalRecords, errorCount, warningCount, validCount, newCustomersCount, noBillingDataCount, duplicateCount, multiplePaymentCount: backendMultiCount, nameMismatchCount, unitRateMismatchCount, netTypeMismatchCount, matchedCount, mismatchCount, notFoundCount, rejectedCount: backendRejectedCount } = masterComparison;
    const hasErrors = (errorCount || 0) > 0;
    const isNewCust = r => r.masterDataFound === false || r.isNewCustomer === true;
    const isPaymentHold = r => r.paymentHold === true;
    const isNoBillOnly = r => r.masterOnly === true || r.noBillingData === true;
    const isPaymentMismatch = r => r.mergedPayment?.mismatch === true;
    const isRejected = r => r.status === 'REJECTED' || r.rejected === true;
    const isNoBill = r => (isNewCust(r) || isPaymentHold(r) || isNoBillOnly(r) || isPaymentMismatch(r)) && !isRejected(r);
    const isMultiplePayment = r => r.status === 'MULTIPLE_PAYMENT' || r.isMultiplePayment === true;
    const isDup = r => !isMultiplePayment(r) && (r.status === 'DUPLICATE' || r.hasDuplicateSources === true || r.isDuplicateEntry === true);
    const multiplePaymentCount = backendMultiCount ?? (rows || []).filter(isMultiplePayment).length;
    const actualDupCount = duplicateCount ?? (rows || []).filter(isDup).length;
    const actualRejectedCount = backendRejectedCount ?? (rows || []).filter(isRejected).length;
    const activeRecordsCount = (rows || []).filter(r => !isRejected(r)).length;

    const searchedRows = (rows || []).filter(r => {
      if (!comparisonSearchText || comparisonSearchText.trim() === '') return true;
      const q = comparisonSearchText.trim().toLowerCase();
      const acc = String(r.accountNo || '').toLowerCase();
      const name = String(r.customerName || r.npayName || '').toLowerCase();
      const ref = String(r.refNo || '').toLowerCase();
      return acc.includes(q) || name.includes(q) || ref.includes(q);
    });

    const nameMismatchRows = searchedRows.filter(r => r.nameMatch === 'MISMATCH');
    const unitRateMismatchRows = searchedRows.filter(r => r.unitRateMatch === 'MISMATCH');
    const netTypeMismatchRows = searchedRows.filter(r => r.netTypeMatch === 'MISMATCH');
    // ── Agreement Expiry Review (additional section — no comparison logic changed) ──
    // Billing month of the current upload = most frequent month among the reading dates.
    const billingMonthKey = (() => {
      const counts = {};
      (rows || []).forEach(r => {
        const d = parseFlexibleDate(r.currReadingDate) || parseFlexibleDate(r.prevReadingDate);
        if (d) { const k = `${d.getUTCFullYear()}-${d.getUTCMonth()}`; counts[k] = (counts[k] || 0) + 1; }
      });
      let best = null;
      Object.entries(counts).forEach(([k, c]) => { if (!best || c > best[1]) best = [k, c]; });
      return best ? best[0] : null;
    })();
    const now = new Date();
    const [bmYear, bmMonth] = billingMonthKey ? billingMonthKey.split('-').map(Number) : [now.getFullYear(), now.getMonth()];
    const billingMonthStart = new Date(Date.UTC(bmYear, bmMonth, 1));
    const billingMonthEnd = new Date(Date.UTC(bmYear, bmMonth + 1, 0, 23, 59, 59));
    const billingMonthLabel = billingMonthStart.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    // Agreement Expiry = Agreement Date + 7 years, categorized against the billing month.
    const agreementRows = (rows || []).map(r => {
      const expiry = computeAgreementExpiry(r.agreementDate);
      return {
        ...r,
        agreementExpiryDate: expiry,
        agreementStatus: agreementExpiryStatus(expiry, billingMonthStart, billingMonthEnd),
        currentUnitRate: r.mainUnitRate ?? r.unitRate ?? r.effectiveUnitRate ?? null
      };
    });
    const agreementExpiredCount = masterComparison.agreementExpiredCount ?? agreementRows.filter(r => r.agreementStatus === 'EXPIRED').length;
    const agreementExpiringCount = masterComparison.agreementExpiringSoonCount ?? agreementRows.filter(r => r.agreementStatus === 'EXPIRING_SOON').length;
    const agreementActiveCount = agreementRows.filter(r => r.agreementStatus === 'ACTIVE').length;
    const filteredRows = searchedRows.filter(r => {
      if (masterComparisonFilter === 'ALL') return !isRejected(r);
      if (masterComparisonFilter === 'VALID') return r.status === 'VALID' || isMultiplePayment(r);
      if (masterComparisonFilter === 'MULTIPLE_PAYMENT') return isMultiplePayment(r);
      if (masterComparisonFilter === 'NO_BILLING_DATA') return isNoBill(r);
      if (masterComparisonFilter === 'REJECTED') return isRejected(r);
      if (masterComparisonFilter === 'DUPLICATE') return isDup(r);
      if (masterComparisonFilter === 'NAME_MISMATCH') return r.nameMatch === 'MISMATCH';
      if (masterComparisonFilter === 'UNIT_RATE_MISMATCH') return r.unitRateMatch === 'MISMATCH';
      if (masterComparisonFilter === 'NET_TYPE_MISMATCH') return r.netTypeMatch === 'MISMATCH';
      if (masterComparisonFilter === 'ERROR') return r.status === 'ERROR';
      if (masterComparisonFilter === 'WARNING') return r.status === 'WARNING';
      if (masterComparisonFilter === 'MISSING_DETAILS') return r.hasMissingDetails === true;
      if (masterComparisonFilter === 'EXPIRED_AGREEMENT') return r.agreementStatus === 'EXPIRED';
      return true;
    });
    return (
      <div>
        <div style={{ background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <CheckCircle size={17} color="#10b981" style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
            <strong style={{ color: 'white' }}>Step 6 — Master Data Comparison (Final Enrichment)</strong>
            <br />
            Main Dataset records have been compared with approved Master Data by Account Number.
            Customer profiles (name, address, bank details, solar type) have been merged. Review and approve to finalize the import and update the Customer Directory.
          </div>
        </div>

        {/* Action buttons (top — matches the layout used in Steps 1–4) */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <button onClick={() => loadMasterComparison()} style={{ background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569', borderRadius: 10, padding: '0.55rem 1.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button onClick={handleApproveMasterComparison} disabled={approving}
            style={{
              background: 'linear-gradient(135deg,#10b981,#059669)',
              color: 'white',
              fontWeight: 600, padding: '0.6rem 1.75rem', borderRadius: 10, border: 'none',
              cursor: approving ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem',
              opacity: approving ? 0.7 : 1
            }}>
            {approving ? <><Loader size={15} className="animate-spin" /> Finalizing...</> : <><CheckCircle size={15} /> Approve & Finalize Import</>}
          </button>
        </div>

        <SearchBar
          value={comparisonSearchText}
          onChange={setComparisonSearchText}
          count={searchedRows.length}
          totalCount={activeRecordsCount || totalRecords || 0}
          onToggleFilters={() => setShowComparisonFilters(!showComparisonFilters)}
          showFilters={showComparisonFilters}
        />

        {/* Filter tabs */}
        {showComparisonFilters && (
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            {[
              { key: 'ALL', label: 'All Records', count: activeRecordsCount || totalRecords || 0, color: '#475569' },
              { key: 'VALID', label: 'Valid', count: validCount || 0, color: '#10b981' },
              { key: 'MULTIPLE_PAYMENT', label: 'Multiple Payments', count: multiplePaymentCount || 0, color: '#818cf8' },
              { key: 'NO_BILLING_DATA', label: 'Outstanding Customers', count: noBillingDataCount || 0, color: '#38bdf8' },
              { key: 'REJECTED', label: 'Rejected', count: actualRejectedCount, color: '#f43f5e' },
              { key: 'DUPLICATE', label: 'Duplicate Records', count: actualDupCount || 0, color: '#ec4899' },
              { key: 'NAME_MISMATCH', label: 'Name Mismatch Review', count: nameMismatchCount || 0, color: '#fb7185' },
              { key: 'UNIT_RATE_MISMATCH', label: 'Unit Rate Mismatch Review', count: unitRateMismatchCount || 0, color: '#D97706' },
              { key: 'NET_TYPE_MISMATCH', label: 'Net Type Mismatch Review', count: netTypeMismatchCount || 0, color: '#a78bfa' },
              { key: 'EXPIRED_AGREEMENT', label: 'Expired / 7 Years Completed', count: agreementExpiredCount, color: '#38bdf8' },
            ].map(tab => (
              <button key={tab.key} type="button" onClick={() => setMasterComparisonFilter(tab.key)}
                style={{
                  padding: '0.45rem 0.9rem', borderRadius: 8,
                  background: masterComparisonFilter === tab.key ? '#EFF6FF' : '#FFFFFF',
                  border: `1px solid ${masterComparisonFilter === tab.key ? '#BFDBFE' : 'var(--border)'}`,
                  color: masterComparisonFilter === tab.key ? '#1D4ED8' : 'var(--text-secondary)',
                  cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600,
                  display: 'flex', alignItems: 'center', gap: '0.4rem', transition: 'all 0.2s ease'
                }}>
                <span>{tab.label}</span>
                <span style={{
                  background: masterComparisonFilter === tab.key ? '#FFFFFF' : '#F1F5F9',
                  color: masterComparisonFilter === tab.key ? '#334155' : tab.color,
                  padding: '0.05rem 0.35rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700
                }}>{tab.count}</span>
              </button>
            ))}
          </div>
        )}

        {masterComparisonFilter === 'NAME_MISMATCH' ? (
          (() => {
            const allAccts = nameMismatchRows.map(r => String(r.accountNo));
            const allSelected = allAccts.length > 0 && allAccts.every(a => nameMismatchSelected.includes(a));
            const toggleOne = (acc) => setNameMismatchSelected(prev => prev.includes(acc) ? prev.filter(a => a !== acc) : [...prev, acc]);
            const toggleAll = () => setNameMismatchSelected(allSelected ? [] : allAccts);
            return (
              <div>
                <div style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <User size={17} color="#f59e0b" style={{ marginTop: 2, flexShrink: 0 }} />
                  <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
                    <strong style={{ color: 'white' }}>Name Mismatch Review</strong>
                    <br />
                    These records matched on Account Number but the NPAY name differs from the Master Data name.
                    If you confirm they refer to the same customer, approve them to mark the record Valid. Approved
                    records are removed from this list and are not re-flagged unless the record is edited.
                  </div>
                </div>

                {nameMismatchRows.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
                    <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
                    <div style={{ fontWeight: 600 }}>No name mismatches to review.</div>
                    <div style={{ fontSize: '0.8rem', marginTop: '0.35rem' }}>All name comparisons are matched or have been approved.</div>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                        {nameMismatchSelected.length} of {nameMismatchRows.length} selected
                      </div>
                      <button type="button" onClick={() => handleApproveNames(nameMismatchSelected)}
                        disabled={nameApproving || nameMismatchSelected.length === 0}
                        style={{
                          background: nameMismatchSelected.length === 0 ? '#F1F5F9' : 'linear-gradient(135deg,#10b981,#059669)',
                          color: nameMismatchSelected.length === 0 ? 'var(--text-muted)' : 'white',
                          fontWeight: 600, padding: '0.55rem 1.25rem', borderRadius: 10, border: 'none',
                          cursor: (nameApproving || nameMismatchSelected.length === 0) ? 'not-allowed' : 'pointer',
                          display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem',
                          opacity: (nameApproving || nameMismatchSelected.length === 0) ? 0.6 : 1
                        }}>
                        {nameApproving ? <><Loader size={14} className="animate-spin" /> Approving...</> : <><CheckCircle size={14} /> Approve Selected ({nameMismatchSelected.length})</>}
                      </button>
                    </div>
                    <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                          <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                            <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left', width: 40 }}>
                              <input type="checkbox" checked={allSelected} onChange={toggleAll} title="Select All" style={{ cursor: 'pointer', width: 15, height: 15 }} />
                            </th>
                            {['Ref No', 'Account No', 'NPAY Name', 'Master Data Name', 'Comparison Status', 'Action'].map(h => (
                              <th key={h} style={{ padding: '0.6rem 0.75rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.7rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {nameMismatchRows.map((row, i) => {
                            const acc = String(row.accountNo);
                            const checked = nameMismatchSelected.includes(acc);
                            const isEditing = editingMismatch && editingMismatch.field === 'name' && String(editingMismatch.accountNo) === acc;
                            return (
                               isEditing ? (
                                 <tr key={row.rowNum ?? acc ?? i} style={{ borderBottom: '1px solid #E2E8F0', background: '#F8FAFC' }}>
                                   <td colSpan={7} style={{ padding: '1rem 1.25rem', background: '#F8FAFC' }}>
                                     <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                                       <div style={{ fontWeight: 700, fontSize: '0.82rem', color: '#007AFF', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                         <User size={14} />
                                         <span>Customer Name Mismatch (Account No: {row.accountNo || '—'})</span>
                                       </div>
                                       
                                       <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
                                         {/* Master Name Field */}
                                         <div>
                                           <label style={{ display: 'block', fontSize: '0.72rem', color: '#475569', marginBottom: '0.35rem', fontWeight: 600 }}>Master Name:</label>
                                           <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                             <input
                                               type="text"
                                               value={editMasterNameValue}
                                               onChange={(e) => setEditMasterNameValue(e.target.value)}
                                               disabled={!editMasterActive}
                                               style={{
                                                 flex: 1,
                                                 padding: '0.45rem 0.75rem',
                                                 borderRadius: 10,
                                                 border: `1px solid ${editMasterActive ? '#007AFF' : '#E2E8F0'}`,
                                                 background: editMasterActive ? '#FFFFFF' : '#F1F5F9',
                                                 color: editMasterActive ? '#0F172A' : '#64748B',
                                                 fontSize: '0.8rem',
                                                 outline: 'none',
                                                 boxShadow: editMasterActive ? '0 0 0 3px rgba(0, 122, 255, 0.12)' : 'none',
                                                 transition: 'all 0.2s'
                                               }}
                                             />
                                             <button
                                               type="button"
                                               onClick={() => setEditMasterActive(!editMasterActive)}
                                               style={{
                                                 padding: '0.45rem 0.85rem',
                                                 borderRadius: 9999,
                                                 background: editMasterActive ? '#EFF6FF' : '#FFFFFF',
                                                 border: `1px solid ${editMasterActive ? '#BFDBFE' : '#E2E8F0'}`,
                                                 color: editMasterActive ? '#007AFF' : '#475569',
                                                 fontSize: '0.75rem',
                                                 fontWeight: 600,
                                                 cursor: 'pointer',
                                                 display: 'inline-flex',
                                                 alignItems: 'center',
                                                 gap: '0.25rem',
                                                 transition: 'all 0.2s'
                                               }}
                                             >
                                               <Pencil size={12} />
                                               <span>Edit</span>
                                             </button>
                                           </div>
                                         </div>
                                         
                                         {/* Uploaded / Source Name Field */}
                                         <div>
                                           <label style={{ display: 'block', fontSize: '0.72rem', color: '#475569', marginBottom: '0.35rem', fontWeight: 600 }}>Uploaded Name:</label>
                                           <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                             <input
                                               type="text"
                                               value={editUploadedNameValue}
                                               onChange={(e) => setEditUploadedNameValue(e.target.value)}
                                               disabled={!editUploadedActive}
                                               style={{
                                                 flex: 1,
                                                 padding: '0.45rem 0.75rem',
                                                 borderRadius: 10,
                                                 border: `1px solid ${editUploadedActive ? '#007AFF' : '#E2E8F0'}`,
                                                 background: editUploadedActive ? '#FFFFFF' : '#F1F5F9',
                                                 color: editUploadedActive ? '#0F172A' : '#64748B',
                                                 fontSize: '0.8rem',
                                                 outline: 'none',
                                                 boxShadow: editUploadedActive ? '0 0 0 3px rgba(0, 122, 255, 0.12)' : 'none',
                                                 transition: 'all 0.2s'
                                               }}
                                             />
                                             <button
                                               type="button"
                                               onClick={() => setEditUploadedActive(!editUploadedActive)}
                                               style={{
                                                 padding: '0.45rem 0.85rem',
                                                 borderRadius: 9999,
                                                 background: editUploadedActive ? '#EFF6FF' : '#FFFFFF',
                                                 border: `1px solid ${editUploadedActive ? '#BFDBFE' : '#E2E8F0'}`,
                                                 color: editUploadedActive ? '#007AFF' : '#475569',
                                                 fontSize: '0.75rem',
                                                 fontWeight: 600,
                                                 cursor: 'pointer',
                                                 display: 'inline-flex',
                                                 alignItems: 'center',
                                                 gap: '0.25rem',
                                                 transition: 'all 0.2s'
                                               }}
                                             >
                                               <Pencil size={12} />
                                               <span>Edit</span>
                                             </button>
                                           </div>
                                         </div>
                                       </div>
                                       
                                       <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem' }}>
                                         <button
                                           type="button"
                                           disabled={editMismatchSaving}
                                           onClick={() => handleSaveDualNames(acc)}
                                           style={{
                                             display: 'inline-flex',
                                             alignItems: 'center',
                                             gap: '0.35rem',
                                             padding: '0.45rem 1.15rem',
                                             borderRadius: 9999,
                                             cursor: editMismatchSaving ? 'not-allowed' : 'pointer',
                                             fontSize: '0.76rem',
                                             fontWeight: 700,
                                             background: '#34C759',
                                             color: 'white',
                                             border: 'none',
                                             boxShadow: '0 2px 8px rgba(52, 199, 89, 0.25)',
                                             opacity: editMismatchSaving ? 0.6 : 1
                                           }}
                                         >
                                           {editMismatchSaving ? <Loader size={12} className="animate-spin" /> : <Save size={12} />}
                                           <span>Save Correction</span>
                                         </button>
                                         
                                         <button
                                           type="button"
                                           disabled={editMismatchSaving}
                                           onClick={() => { setEditingMismatch(null); }}
                                           style={{
                                             display: 'inline-flex',
                                             alignItems: 'center',
                                             gap: '0.35rem',
                                             padding: '0.45rem 1.15rem',
                                             borderRadius: 9999,
                                             cursor: 'pointer',
                                             fontSize: '0.76rem',
                                             fontWeight: 600,
                                             background: '#FFFFFF',
                                             border: '1px solid #E2E8F0',
                                             color: '#475569'
                                           }}
                                         >
                                           <span>Cancel</span>
                                         </button>
                                       </div>
                                     </div>
                                   </td>
                                 </tr>
                               ) : (
                                 <tr key={row.rowNum ?? acc ?? i} style={{ borderBottom: '1px solid #E2E8F0', background: checked ? 'rgba(16,185,129,0.06)' : i % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                                   <td style={{ padding: '0.5rem 0.75rem' }}>
                                     <input type="checkbox" checked={checked} onChange={() => toggleOne(acc)} style={{ cursor: 'pointer', width: 15, height: 15 }} />
                                   </td>
                                   <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.refNo || '—'}</td>
                                   <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.accountNo || '—'}</td>
                                   <td style={{ padding: '0.5rem 0.75rem', maxWidth: 200 }}>{row.npayName || '—'}</td>
                                   <td style={{ padding: '0.5rem 0.75rem', maxWidth: 200 }}>{row.masterName || '—'}</td>
                                   <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                     <span style={{ padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700, background: 'rgba(245,158,11,0.15)', color: '#f59e0b' }}>Name Mismatch</span>
                                   </td>
                                   <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                     <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                       <button type="button" onClick={() => handleApproveNames([acc])} disabled={nameApproving}
                                         style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: nameApproving ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', opacity: nameApproving ? 0.6 : 1 }}>
                                         <CheckCircle size={12} /> Approve Name
                                       </button>
                                       <button type="button" onClick={() => {
                                         setEditingMismatch({ field: 'name', accountNo: acc });
                                         setEditMasterNameValue(row.masterName || '');
                                         setEditUploadedNameValue(row.npayName || '');
                                         setEditMasterActive(false);
                                         setEditUploadedActive(false);
                                       }}
                                         style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)', color: '#3b82f6' }}>
                                         <Pencil size={12} /> Edit Name
                                       </button>
                                     </div>
                                   </td>
                                 </tr>
                               )
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })()
        ) : masterComparisonFilter === 'UNIT_RATE_MISMATCH' ? (
          (() => {
            const allAccts = unitRateMismatchRows.map(r => String(r.accountNo));
            const allSelected = allAccts.length > 0 && allAccts.every(a => unitRateMismatchSelected.includes(a));
            const toggleOne = (acc) => setUnitRateMismatchSelected(prev => prev.includes(acc) ? prev.filter(a => a !== acc) : [...prev, acc]);
            const toggleAll = () => setUnitRateMismatchSelected(allSelected ? [] : allAccts);
            return (
              <div>
                <div style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <AlertTriangle size={17} color="#f59e0b" style={{ marginTop: 2, flexShrink: 0 }} />
                  <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
                    <strong style={{ color: 'white' }}>Unit Rate Mismatch Review</strong>
                    <br />
                    These records matched on Account Number but the approved Master Data Unit Rate differs
                    from the Main Data Set (NGEN) Unit Rate. If you confirm the difference is acceptable,
                    approve them to mark the record Valid. Approved records are removed from this list and
                    are not re-flagged unless the Unit Rate changes.
                  </div>
                </div>

                {unitRateMismatchRows.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
                    <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
                    <div style={{ fontWeight: 600 }}>No unit rate mismatches to review.</div>
                    <div style={{ fontSize: '0.8rem', marginTop: '0.35rem' }}>All Unit Rate comparisons are matched or have been approved.</div>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                        {unitRateMismatchSelected.length} of {unitRateMismatchRows.length} selected
                      </div>
                      <button type="button" onClick={() => handleApproveUnitRates(unitRateMismatchSelected)}
                        disabled={unitRateApproving || unitRateMismatchSelected.length === 0}
                        style={{
                          background: unitRateMismatchSelected.length === 0 ? '#F1F5F9' : 'linear-gradient(135deg,#10b981,#059669)',
                          color: unitRateMismatchSelected.length === 0 ? 'var(--text-muted)' : 'white',
                          fontWeight: 600, padding: '0.55rem 1.25rem', borderRadius: 10, border: 'none',
                          cursor: (unitRateApproving || unitRateMismatchSelected.length === 0) ? 'not-allowed' : 'pointer',
                          display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem',
                          opacity: (unitRateApproving || unitRateMismatchSelected.length === 0) ? 0.6 : 1
                        }}>
                        {unitRateApproving ? <><Loader size={14} className="animate-spin" /> Approving...</> : <><CheckCircle size={14} /> Approve Selected ({unitRateMismatchSelected.length})</>}
                      </button>
                    </div>
                    <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                          <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                            <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left', width: 40 }}>
                              <input type="checkbox" checked={allSelected} onChange={toggleAll} title="Select All" style={{ cursor: 'pointer', width: 15, height: 15 }} />
                            </th>
                            {['Ref No', 'Account No', 'Master Data Unit Rate', 'Main Data Set (NGEN) Unit Rate', 'Comparison Status', 'Action'].map(h => (
                              <th key={h} style={{ padding: '0.6rem 0.75rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.7rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {unitRateMismatchRows.map((row, i) => {
                            const acc = String(row.accountNo);
                            const checked = unitRateMismatchSelected.includes(acc);
                            const isEditingThisRow = editingMismatch && editingMismatch.field === 'unitRate' && String(editingMismatch.accountNo) === acc;

                            return (
                              <tr key={row.rowNum ?? acc ?? i} style={{ borderBottom: '1px solid #E2E8F0', background: checked ? 'rgba(16,185,129,0.06)' : i % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                                <td style={{ padding: '0.5rem 0.75rem' }}>
                                  <input type="checkbox" checked={checked} onChange={() => toggleOne(acc)} style={{ cursor: 'pointer', width: 15, height: 15 }} />
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.refNo || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.accountNo || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>
                                  {isEditingThisRow ? (
                                    <input type="number" step="any" value={editMasterRateValue} placeholder="Master Rate" onChange={e => setEditMasterRateValue(e.target.value)}
                                      onKeyDown={e => { if (e.key === 'Enter') handleEditBothUnitRates(acc, editMasterRateValue, editMainRateValue); if (e.key === 'Escape') { setEditingMismatch(null); setEditMasterRateValue(''); setEditMainRateValue(''); } }}
                                      style={{ width: '120px', padding: '0.3rem 0.5rem', borderRadius: 6, border: '1px solid rgba(16,185,129,0.5)', background: '#F1F5F9', color: 'white', fontSize: '0.78rem', fontFamily: 'monospace' }} />
                                  ) : (row.masterUnitRate ?? '—')}
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>
                                  {isEditingThisRow ? (
                                    <input type="number" step="any" value={editMainRateValue} placeholder="Main Rate" onChange={e => setEditMainRateValue(e.target.value)}
                                      onKeyDown={e => { if (e.key === 'Enter') handleEditBothUnitRates(acc, editMasterRateValue, editMainRateValue); if (e.key === 'Escape') { setEditingMismatch(null); setEditMasterRateValue(''); setEditMainRateValue(''); } }}
                                      style={{ width: '120px', padding: '0.3rem 0.5rem', borderRadius: 6, border: '1px solid rgba(16,185,129,0.5)', background: '#F1F5F9', color: 'white', fontSize: '0.78rem', fontFamily: 'monospace' }} />
                                  ) : (row.mainUnitRate ?? '—')}
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                  <span style={{ padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700, background: 'rgba(245,158,11,0.15)', color: '#f59e0b' }}>Unit Rate Mismatch</span>
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                  {isEditingThisRow ? (
                                    <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                      <button type="button" onClick={() => handleEditBothUnitRates(acc, editMasterRateValue, editMainRateValue)} disabled={editMismatchSaving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: editMismatchSaving ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', opacity: editMismatchSaving ? 0.6 : 1 }}>
                                        {editMismatchSaving ? <Loader size={12} className="animate-spin" /> : <Save size={12} />} Save
                                      </button>
                                      <button type="button" onClick={() => { setEditingMismatch(null); setEditMasterRateValue(''); setEditMainRateValue(''); }} disabled={editMismatchSaving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569' }}>
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                      <button type="button" onClick={() => handleApproveUnitRates([acc])} disabled={unitRateApproving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: unitRateApproving ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', opacity: unitRateApproving ? 0.6 : 1 }}>
                                        <CheckCircle size={12} /> Approve Unit Rate
                                      </button>
                                      <button type="button" onClick={() => { setEditingMismatch({ field: 'unitRate', accountNo: acc }); setEditMasterRateValue(row.masterUnitRate ?? ''); setEditMainRateValue(row.mainUnitRate ?? ''); }}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)', color: '#3b82f6' }}>
                                        <Pencil size={12} /> Edit Unit Rates
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })()
        ) : masterComparisonFilter === 'NET_TYPE_MISMATCH' ? (
          (() => {
            const allAccts = netTypeMismatchRows.map(r => String(r.accountNo));
            const allSelected = allAccts.length > 0 && allAccts.every(a => netTypeMismatchSelected.includes(a));
            const toggleOne = (acc) => setNetTypeMismatchSelected(prev => prev.includes(acc) ? prev.filter(a => a !== acc) : [...prev, acc]);
            const toggleAll = () => setNetTypeMismatchSelected(allSelected ? [] : allAccts);
            return (
              <div>
                <div style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <AlertTriangle size={17} color="#f59e0b" style={{ marginTop: 2, flexShrink: 0 }} />
                  <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
                    <strong style={{ color: 'white' }}>Net Type Mismatch Review</strong>
                    <br />
                    These records matched on Account Number but the Master Data Net Type differs from the
                    Main Data Set Net Type even after normalization (equivalents such as "Net Accounting"
                    and "ACCOUNTING" are treated as matches). If you confirm the difference is acceptable,
                    approve them to mark the record Valid. Approved records are removed from this list and
                    are not re-flagged unless the Net Type changes.
                  </div>
                </div>

                {netTypeMismatchRows.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
                    <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
                    <div style={{ fontWeight: 600 }}>No net type mismatches to review.</div>
                    <div style={{ fontSize: '0.8rem', marginTop: '0.35rem' }}>All Net Type comparisons are matched or have been approved.</div>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                        {netTypeMismatchSelected.length} of {netTypeMismatchRows.length} selected
                      </div>
                      <button type="button" onClick={() => handleApproveNetTypes(netTypeMismatchSelected)}
                        disabled={netTypeApproving || netTypeMismatchSelected.length === 0}
                        style={{
                          background: netTypeMismatchSelected.length === 0 ? '#F1F5F9' : 'linear-gradient(135deg,#10b981,#059669)',
                          color: netTypeMismatchSelected.length === 0 ? 'var(--text-muted)' : 'white',
                          fontWeight: 600, padding: '0.55rem 1.25rem', borderRadius: 10, border: 'none',
                          cursor: (netTypeApproving || netTypeMismatchSelected.length === 0) ? 'not-allowed' : 'pointer',
                          display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem',
                          opacity: (netTypeApproving || netTypeMismatchSelected.length === 0) ? 0.6 : 1
                        }}>
                        {netTypeApproving ? <><Loader size={14} className="animate-spin" /> Approving...</> : <><CheckCircle size={14} /> Approve Selected ({netTypeMismatchSelected.length})</>}
                      </button>
                    </div>
                    <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                          <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                            <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left', width: 40 }}>
                              <input type="checkbox" checked={allSelected} onChange={toggleAll} title="Select All" style={{ cursor: 'pointer', width: 15, height: 15 }} />
                            </th>
                            {['Ref No', 'Account No', 'Master Data Net Type', 'Main Data Set Net Type', 'Comparison Status', 'Action'].map(h => (
                              <th key={h} style={{ padding: '0.6rem 0.75rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.7rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {netTypeMismatchRows.map((row, i) => {
                            const acc = String(row.accountNo);
                            const checked = netTypeMismatchSelected.includes(acc);
                            const isEditing = editingMismatch && editingMismatch.field === 'netType' && String(editingMismatch.accountNo) === acc;
                            return (
                              <tr key={row.rowNum ?? acc ?? i} style={{ borderBottom: '1px solid #E2E8F0', background: checked ? 'rgba(16,185,129,0.06)' : i % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                                <td style={{ padding: '0.5rem 0.75rem' }}>
                                  <input type="checkbox" checked={checked} onChange={() => toggleOne(acc)} style={{ cursor: 'pointer', width: 15, height: 15 }} />
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.refNo || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.accountNo || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem' }}>
                                  {isEditing ? (
                                    <select
                                      value={editMasterNetTypeValue}
                                      autoFocus
                                      onChange={e => setEditMasterNetTypeValue(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') handleEditBothNetTypes(acc, editMasterNetTypeValue, editMainNetTypeValue);
                                        if (e.key === 'Escape') { setEditingMismatch(null); setEditMasterNetTypeValue(''); setEditMainNetTypeValue(''); }
                                      }}
                                      style={{ minWidth: '145px', padding: '0.35rem 0.55rem', borderRadius: 8, border: '1.5px solid #10b981', background: '#FFFFFF', color: '#1E293B', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', outline: 'none', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}
                                    >
                                      <option value="Net Accounting">Net Accounting</option>
                                      <option value="Net Plus">Net Plus</option>
                                      <option value="Net Plus Plus">Net Plus Plus</option>
                                      <option value="Net Metering">Net Metering</option>
                                    </select>
                                  ) : (row.masterNetType || '—')}
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem' }}>
                                  {isEditing ? (
                                    <select
                                      value={editMainNetTypeValue}
                                      onChange={e => setEditMainNetTypeValue(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') handleEditBothNetTypes(acc, editMasterNetTypeValue, editMainNetTypeValue);
                                        if (e.key === 'Escape') { setEditingMismatch(null); setEditMasterNetTypeValue(''); setEditMainNetTypeValue(''); }
                                      }}
                                      style={{ minWidth: '145px', padding: '0.35rem 0.55rem', borderRadius: 8, border: '1.5px solid #10b981', background: '#FFFFFF', color: '#1E293B', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', outline: 'none', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}
                                    >
                                      <option value="Net Accounting">Net Accounting</option>
                                      <option value="Net Plus">Net Plus</option>
                                      <option value="Net Plus Plus">Net Plus Plus</option>
                                      <option value="Net Metering">Net Metering</option>
                                    </select>
                                  ) : (row.mainNetType || '—')}
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                  <span style={{ padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700, background: 'rgba(245,158,11,0.15)', color: '#f59e0b' }}>Net Type Mismatch</span>
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                  {isEditing ? (
                                    <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                      <button type="button" onClick={() => handleEditBothNetTypes(acc, editMasterNetTypeValue, editMainNetTypeValue)} disabled={editMismatchSaving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: editMismatchSaving ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', opacity: editMismatchSaving ? 0.6 : 1 }}>
                                        {editMismatchSaving ? <Loader size={12} className="animate-spin" /> : <Save size={12} />} Save
                                      </button>
                                      <button type="button" onClick={() => { setEditingMismatch(null); setEditMasterNetTypeValue(''); setEditMainNetTypeValue(''); }} disabled={editMismatchSaving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569' }}>
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                      <button type="button" onClick={() => handleApproveNetTypes([acc])} disabled={netTypeApproving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: netTypeApproving ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', opacity: netTypeApproving ? 0.6 : 1 }}>
                                        <CheckCircle size={12} /> Approve Net Type
                                      </button>
                                      <button type="button" onClick={() => {
                                        const normalizeOpt = (cur) => {
                                          const s = (cur || '').trim();
                                          const lower = s.toLowerCase().replace(/[^a-z0-9]/g, '');
                                          if (lower.includes('plusplus')) return 'Net Plus Plus';
                                          if (lower.includes('plus')) return 'Net Plus';
                                          if (lower.includes('metering')) return 'Net Metering';
                                          if (lower.includes('accounting')) return 'Net Accounting';
                                          return s || 'Net Accounting';
                                        };
                                        const masterInit = normalizeOpt(row.masterNetType);
                                        const mainInit = normalizeOpt(row.mainNetType);
                                        setEditingMismatch({ field: 'netType', accountNo: acc });
                                        setEditMasterNetTypeValue(masterInit);
                                        setEditMainNetTypeValue(mainInit);
                                      }}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)', color: '#3b82f6' }}>
                                        <Pencil size={12} /> Edit Net Type
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })()
        ) : masterComparisonFilter === 'EXPIRED_AGREEMENT' ? (
          (() => {
            const statusMeta = {
              EXPIRED: { label: 'Expired', color: '#ef4444', bg: 'rgba(239,68,68,0.15)', rowBg: 'rgba(239,68,68,0.07)' },
              EXPIRING_SOON: { label: 'Expiring Soon', color: '#f97316', bg: 'rgba(249,115,22,0.15)', rowBg: 'rgba(249,115,22,0.07)' },
              ACTIVE: { label: 'Active', color: '#10b981', bg: 'rgba(16,185,129,0.15)', rowBg: 'rgba(16,185,129,0.04)' },
              UNKNOWN: { label: 'No Agreement Date', color: '#64748B', bg: '#F1F5F9', rowBg: 'transparent' }
            };
            const fmtDate = (d) => d ? d.toISOString().slice(0, 10) : '—';
            const list = agreementRows.filter(r => {
              if (agreementExpiryFilter !== 'ALL' && r.agreementStatus !== agreementExpiryFilter) return false;
              if (!comparisonSearchText || comparisonSearchText.trim() === '') return true;
              const q = comparisonSearchText.trim().toLowerCase();
              const acc = String(r.accountNo || '').toLowerCase();
              const name = String(r.customerName || r.npayName || '').toLowerCase();
              const ref = String(r.refNo || '').toLowerCase();
              return acc.includes(q) || name.includes(q) || ref.includes(q);
            });
            const sortVal = (r, key) => {
              switch (key) {
                case 'refNo': return String(r.refNo || '');
                case 'accountNo': return String(r.accountNo || '');
                case 'customerName': return String(r.customerName || '').toLowerCase();
                case 'agreementDate': { const d = parseFlexibleDate(r.agreementDate); return d ? d.getTime() : Infinity; }
                case 'expiryDate': return r.agreementExpiryDate ? r.agreementExpiryDate.getTime() : Infinity;
                case 'unitRate': return r.currentUnitRate != null ? Number(r.currentUnitRate) : Infinity;
                case 'status': return ({ EXPIRED: 0, EXPIRING_SOON: 1, ACTIVE: 2, UNKNOWN: 3 })[r.agreementStatus];
                default: return 0;
              }
            };
            const sorted = [...list].sort((a, b) => {
              const va = sortVal(a, agreementExpirySort.key);
              const vb = sortVal(b, agreementExpirySort.key);
              const cmp = typeof va === 'string' || typeof vb === 'string'
                ? String(va).localeCompare(String(vb), undefined, { numeric: true })
                : (va === vb ? 0 : va < vb ? -1 : 1);
              return agreementExpirySort.dir === 'asc' ? cmp : -cmp;
            });
            const toggleSort = (key) => setAgreementExpirySort(prev =>
              prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });
            const selectableAccts = sorted.filter(r => r.accountNo != null && String(r.accountNo).trim() !== '').map(r => String(r.accountNo));
            const allSelected = selectableAccts.length > 0 && selectableAccts.every(a => agreementExpirySelected.includes(a));
            const toggleOne = (acc) => setAgreementExpirySelected(prev => prev.includes(acc) ? prev.filter(a => a !== acc) : [...prev, acc]);
            const toggleAll = () => setAgreementExpirySelected(allSelected ? [] : selectableAccts);
            const sortableCols = [
              { key: 'refNo', label: 'Ref No' },
              { key: 'accountNo', label: 'Account No' },
              { key: 'customerName', label: 'Customer Name' },
              { key: 'agreementDate', label: 'Agreement Date' },
              { key: 'expiryDate', label: 'Agreement Expiry Date' },
              { key: 'unitRate', label: 'Current Unit Rate' },
              { key: 'status', label: 'Status' },
            ];
            const subFilters = [
              { key: 'ALL', label: 'All', count: agreementRows.length, color: '#475569' },
              { key: 'EXPIRED', label: 'Expired', count: agreementExpiredCount, color: '#ef4444' },
              { key: 'EXPIRING_SOON', label: 'Expiring Soon', count: agreementExpiringCount, color: '#f97316' },
              { key: 'ACTIVE', label: 'Active', count: agreementActiveCount, color: '#10b981' },
            ];
            return (
              <div>
                <div style={{ background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <Clock size={17} color="#ef4444" style={{ marginTop: 2, flexShrink: 0 }} />
                  <div style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.7 }}>
                    <strong style={{ color: 'white' }}>Agreement Expiry Review</strong>
                    <br />
                    Agreement Expiry = Agreement Date + 7 years, compared against the uploaded billing month
                    (<strong style={{ color: 'white' }}>{billingMonthLabel}</strong>).
                    Records already past 7 years are <span style={{ color: '#ef4444', fontWeight: 700 }}>Expired</span>,
                    records reaching 7 years within the billing month are <span style={{ color: '#f97316', fontWeight: 700 }}>Expiring Soon</span>,
                    and the rest are <span style={{ color: '#10b981', fontWeight: 700 }}>Active</span>.
                    You can update the Unit Rate here — every change is applied immediately and recorded in the audit log below.
                  </div>
                </div>

                {/* Sub-filter chips: All / Expired / Expiring Soon / Active */}
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
                  {subFilters.map(f => (
                    <button key={f.key} type="button" onClick={() => setAgreementExpiryFilter(f.key)}
                      style={{
                        padding: '0.4rem 0.85rem', borderRadius: 8,
                        background: agreementExpiryFilter === f.key ? '#F1F5F9' : 'transparent',
                        border: agreementExpiryFilter === f.key ? '1px solid rgba(255,255,255,0.15)' : '1px solid transparent',
                        color: agreementExpiryFilter === f.key ? 'white' : 'var(--text-secondary)',
                        cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600,
                        display: 'flex', alignItems: 'center', gap: '0.4rem', transition: 'all 0.2s ease'
                      }}>
                      <span>{f.label}</span>
                      <span style={{
                        background: agreementExpiryFilter === f.key ? f.color : '#F1F5F9',
                        color: agreementExpiryFilter === f.key ? 'black' : f.color,
                        padding: '0.05rem 0.35rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700
                      }}>{f.count}</span>
                    </button>
                  ))}
                </div>

                {sorted.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
                    <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
                    <div style={{ fontWeight: 600 }}>No agreement records found for this filter.</div>
                  </div>
                ) : (
                  <>
                    {/* Bulk actions: Select All / Bulk Edit Unit Rate / Bulk Approve */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <button type="button" onClick={toggleAll}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.4rem 0.85rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.76rem', fontWeight: 600, background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569' }}>
                          <Check size={13} /> {allSelected ? 'Clear Selection' : 'Select All'}
                        </button>
                        <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                          {agreementExpirySelected.length} of {selectableAccts.length} selected
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        {bulkRateEditOpen ? (
                          <div style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center' }}>
                            <input type="number" step="any" min="0" value={bulkRateValue} autoFocus placeholder="New Unit Rate"
                              onChange={e => setBulkRateValue(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') handleBulkAgreementRateEdit(sorted); if (e.key === 'Escape') { setBulkRateEditOpen(false); setBulkRateValue(''); } }}
                              style={{ width: 130, padding: '0.45rem 0.6rem', borderRadius: 8, border: '1px solid rgba(59,130,246,0.5)', background: '#F1F5F9', color: 'white', fontSize: '0.78rem', fontFamily: 'monospace' }} />
                            <button type="button" onClick={() => handleBulkAgreementRateEdit(sorted)} disabled={agreementRateSaving}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.45rem 0.85rem', borderRadius: 8, cursor: agreementRateSaving ? 'not-allowed' : 'pointer', fontSize: '0.76rem', fontWeight: 700, background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)', color: '#3b82f6', opacity: agreementRateSaving ? 0.6 : 1 }}>
                              {agreementRateSaving ? <Loader size={13} className="animate-spin" /> : <Save size={13} />} Apply to Selected ({agreementExpirySelected.length})
                            </button>
                            <button type="button" onClick={() => { setBulkRateEditOpen(false); setBulkRateValue(''); }} disabled={agreementRateSaving}
                              style={{ padding: '0.45rem 0.85rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.76rem', fontWeight: 600, background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569' }}>
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setBulkRateEditOpen(true)} disabled={agreementExpirySelected.length === 0}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.45rem 0.95rem', borderRadius: 8, cursor: agreementExpirySelected.length === 0 ? 'not-allowed' : 'pointer', fontSize: '0.78rem', fontWeight: 600, background: agreementExpirySelected.length === 0 ? '#F1F5F9' : 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)', color: agreementExpirySelected.length === 0 ? 'var(--text-muted)' : '#3b82f6', opacity: agreementExpirySelected.length === 0 ? 0.6 : 1 }}>
                            <Pencil size={13} /> Bulk Edit Unit Rate
                          </button>
                        )}
                        <button type="button" onClick={() => handleApproveAgreements(agreementExpirySelected)}
                          disabled={agreementExpirySelected.length === 0}
                          style={{
                            background: agreementExpirySelected.length === 0 ? '#F1F5F9' : 'linear-gradient(135deg,#10b981,#059669)',
                            color: agreementExpirySelected.length === 0 ? 'var(--text-muted)' : 'white',
                            fontWeight: 600, padding: '0.5rem 1.15rem', borderRadius: 10, border: 'none',
                            cursor: agreementExpirySelected.length === 0 ? 'not-allowed' : 'pointer',
                            display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem',
                            opacity: agreementExpirySelected.length === 0 ? 0.6 : 1
                          }}>
                          <CheckCircle size={14} /> Bulk Approve ({agreementExpirySelected.length})
                        </button>
                      </div>
                    </div>

                    <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)', marginBottom: '1rem' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                          <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                            <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left', width: 40 }}>
                              <input type="checkbox" checked={allSelected} onChange={toggleAll} title="Select All" style={{ cursor: 'pointer', width: 15, height: 15 }} />
                            </th>
                            {sortableCols.map(col => (
                              <th key={col.key} onClick={() => toggleSort(col.key)} title="Click to sort"
                                style={{ padding: '0.6rem 0.75rem', textAlign: 'left', fontWeight: 600, color: agreementExpirySort.key === col.key ? 'white' : 'var(--text-secondary)', fontSize: '0.7rem', textTransform: 'uppercase', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}>
                                {col.label} {agreementExpirySort.key === col.key ? (agreementExpirySort.dir === 'asc' ? '▲' : '▼') : <span style={{ opacity: 0.35 }}>⇅</span>}
                              </th>
                            ))}
                            <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.7rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sorted.map((row, i) => {
                            const acc = row.accountNo != null ? String(row.accountNo) : '';
                            const meta = statusMeta[row.agreementStatus];
                            const checked = acc !== '' && agreementExpirySelected.includes(acc);
                            const approved = acc !== '' ? agreementApproved[acc] : null;
                            const isEditing = editingAgreementRate === acc && acc !== '';
                            return (
                              <tr key={row.rowNum ?? acc ?? i}
                                style={{ borderBottom: '1px solid #E2E8F0', borderLeft: `3px solid ${row.agreementStatus === 'UNKNOWN' ? 'transparent' : meta.color}`, background: checked ? '#F1F5F9' : meta.rowBg }}>
                                <td style={{ padding: '0.5rem 0.75rem' }}>
                                  <input type="checkbox" checked={checked} disabled={acc === ''} onChange={() => toggleOne(acc)} style={{ cursor: acc === '' ? 'not-allowed' : 'pointer', width: 15, height: 15 }} />
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.refNo || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.accountNo || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.customerName || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.agreementDate || '—'}</td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', fontWeight: 600, color: meta.color }}>{fmtDate(row.agreementExpiryDate)}</td>
                                <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>
                                  {isEditing ? (
                                    <input type="number" step="any" min="0" value={agreementRateValue} autoFocus onChange={e => setAgreementRateValue(e.target.value)}
                                      onKeyDown={e => { if (e.key === 'Enter') handleSaveAgreementRateInline(row); if (e.key === 'Escape') { setEditingAgreementRate(null); setAgreementRateValue(''); } }}
                                      style={{ width: 110, padding: '0.3rem 0.5rem', borderRadius: 6, border: '1px solid rgba(59,130,246,0.5)', background: '#F1F5F9', color: 'white', fontSize: '0.78rem', fontFamily: 'monospace' }} />
                                  ) : (row.currentUnitRate ?? '—')}
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                  <span style={{ padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700, background: meta.bg, color: meta.color }}>{meta.label}</span>
                                  {approved && (
                                    <div style={{ fontSize: '0.62rem', color: '#10b981', marginTop: '0.2rem' }} title={`Approved by ${approved.approvedBy} on ${new Date(approved.approvedAt).toLocaleString()}`}>
                                      ✓ Reviewed by {approved.approvedBy}
                                    </div>
                                  )}
                                </td>
                                <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                                  {isEditing ? (
                                    <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                      <button type="button" onClick={() => handleSaveAgreementRateInline(row)} disabled={agreementRateSaving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: agreementRateSaving ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', opacity: agreementRateSaving ? 0.6 : 1 }}>
                                        {agreementRateSaving ? <Loader size={12} className="animate-spin" /> : <Save size={12} />} Save
                                      </button>
                                      <button type="button" onClick={() => { setEditingAgreementRate(null); setAgreementRateValue(''); }} disabled={agreementRateSaving}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569' }}>
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                      <button type="button" disabled={acc === '' || agreementRateSaving}
                                        onClick={() => { setEditingAgreementRate(acc); setAgreementRateValue(row.currentUnitRate ?? ''); }}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: acc === '' ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)', color: '#3b82f6', opacity: acc === '' ? 0.5 : 1 }}>
                                        <Pencil size={12} /> Edit Unit Rate
                                      </button>
                                      {!approved && (
                                        <button type="button" disabled={acc === ''} onClick={() => handleApproveAgreements([acc])}
                                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.7rem', borderRadius: 8, cursor: acc === '' ? 'not-allowed' : 'pointer', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#10b981', opacity: acc === '' ? 0.5 : 1 }}>
                                          <CheckCircle size={12} /> Approve
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {/* Unit Rate edit audit log (old value, new value, edited by, edited time) */}
                <div style={{ marginBottom: '1.5rem' }}>
                  <button type="button" onClick={() => setShowAgreementAudit(!showAgreementAudit)}
                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.18)', borderRadius: 10, padding: '0.7rem 1.2rem', cursor: 'pointer', color: '#3b82f6', fontWeight: 600, fontSize: '0.84rem', width: '100%', justifyContent: 'space-between' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Clock size={15} /> Unit Rate Edit Audit Log ({agreementRateAudit.length})
                    </span>
                    <span style={{ fontSize: '0.78rem', color: '#64748B' }}>{showAgreementAudit ? '▲ Hide' : '▼ Show'}</span>
                  </button>
                  {showAgreementAudit && (
                    <div style={{ border: '1px solid rgba(59,130,246,0.12)', borderTop: 'none', borderRadius: '0 0 10px 10px', overflow: 'hidden', background: 'rgba(20,20,25,0.4)' }}>
                      {agreementRateAudit.length === 0 ? (
                        <div style={{ padding: '1.25rem', textAlign: 'center', color: '#64748B', fontSize: '0.8rem' }}>No Unit Rate edits recorded in this session yet.</div>
                      ) : (
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                          <thead>
                            <tr style={{ background: 'rgba(59,130,246,0.05)', borderBottom: '1px solid rgba(59,130,246,0.1)' }}>
                              {['Ref No', 'Account No', 'Customer Name', 'Old Unit Rate', 'New Unit Rate', 'Edited By', 'Edited Time'].map(h => (
                                <th key={h} style={{ padding: '0.65rem 0.85rem', textAlign: 'left', fontWeight: 600, color: '#3b82f6', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.5px', whiteSpace: 'nowrap' }}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {agreementRateAudit.map((entry, i) => (
                              <tr key={i} style={{ borderBottom: '1px solid #E2E8F0', background: i % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}>
                                <td style={{ padding: '0.55rem 0.85rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{entry.refNo}</td>
                                <td style={{ padding: '0.55rem 0.85rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{entry.accountNo}</td>
                                <td style={{ padding: '0.55rem 0.85rem', whiteSpace: 'nowrap' }}>{entry.customerName}</td>
                                <td style={{ padding: '0.55rem 0.85rem', fontFamily: 'monospace', color: '#f87171' }}>{entry.oldValue ?? '—'}</td>
                                <td style={{ padding: '0.55rem 0.85rem', fontFamily: 'monospace', color: '#059669', fontWeight: 700 }}>{entry.newValue}</td>
                                <td style={{ padding: '0.55rem 0.85rem', whiteSpace: 'nowrap' }}>{entry.editedBy}</td>
                                <td style={{ padding: '0.55rem 0.85rem', fontFamily: 'monospace', color: '#64748B', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{new Date(entry.editedAt).toLocaleString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()
        ) : (() => {
          const pagedComparisonRows = comparisonPageSize === 'ALL'
            ? filteredRows
            : filteredRows.slice((comparisonPage - 1) * comparisonPageSize, comparisonPage * comparisonPageSize);

          if (filteredRows.length === 0) {
            return (
              <div style={{ textAlign: 'center', padding: '3rem', color: '#475569' }}>
                <CheckCircle size={40} color="#10b981" style={{ marginBottom: '0.75rem' }} />
                <div style={{ fontWeight: 600 }}>No visible records found for this filter.</div>
              </div>
            );
          }

          return (
            <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                    {['Ref No', 'Account No', 'Customer Name', 'Address', 'Cost Code', 'Mobile Number', 'Panel Capacity', 'Agreement Date', 'Bank Code', 'Branch Code', 'Bank Account No', 'Net Type', 'Unit Rate', 'Fix/Variable', 'L-Code', 'Previous Reading Date', 'Current Reading Date', 'kWh Import', 'kWh Export', 'kWh Unit Sales', 'kWh Sales Amount', 'Bill Outstanding Set Off', 'Retention Money', 'Payment Settled', 'Outstanding Balance', 'Master Match', 'Net Type Check', 'Name Check', 'Unit Rate Check', 'Status', 'Issues'].map(h => (
                      <th key={h} style={{ padding: '0.6rem 0.75rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.7rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedComparisonRows.map((row, i) => {
                    const rowIndex = (comparisonPage - 1) * (comparisonPageSize === 'ALL' ? 0 : comparisonPageSize) + i;
                    const rowKey = row.rowNum ?? row.accountNo ?? rowIndex;
                    const expanded = comparisonExpandedRow === rowKey;
                    const errorCount = row.errors?.length || 0;
                    const warningCount = row.warnings?.length || 0;
                    const isMulti = isMultiplePayment(row);
                    const isDuplicate = isDup(row);
                    const hasDetail = errorCount + warningCount > 0 || row.status === 'REJECTED' || !!row.multiplePaymentReason;
                    return (
                      <React.Fragment key={rowKey}>
                        <tr onClick={() => hasDetail && setComparisonExpandedRow(expanded ? null : rowKey)}
                          style={{ borderBottom: '1px solid #E2E8F0', cursor: hasDetail ? 'pointer' : 'default', borderLeft: row.status === 'REJECTED' ? '3px solid #f43f5e' : row.status === 'ERROR' ? '3px solid #ef4444' : isMulti ? '3px solid #818cf8' : '3px solid transparent', background: expanded ? 'rgba(99,102,241,0.06)' : row.status === 'REJECTED' ? 'rgba(244,63,94,0.05)' : row.status === 'ERROR' ? 'rgba(239,68,68,0.07)' : isMulti ? 'rgba(129,140,248,0.03)' : rowIndex % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                          <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.refNo || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{row.accountNo || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.customerName || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.customerAddress || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.costCode || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', fontFamily: 'monospace' }}>{row.mobileNo || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.panelCapacity ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.agreementDate || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.bankCode || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.branchCode || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap', fontFamily: 'monospace' }}>{row.bankAccountNo || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.solarType || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.unitRate ?? row.effectiveUnitRate ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.tariffType || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.billingMode || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.prevReadingDate || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>{row.currReadingDate || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.kwhImport ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.kwhExport ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.kwhSales ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.energyPurchase ?? row.salesAmount ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.billSetOff ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.retentionMoney ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.payment ?? row.paymentSettled ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontFamily: 'monospace' }}>{row.outstandingBalance ?? '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>
                          {row.masterMatchStatus === 'MATCHED' ? <span style={{ color: '#10b981', fontWeight: 600, fontSize: '0.72rem' }}>Matched</span>
                            : row.masterMatchStatus === 'NOT_FOUND' ? <span style={{ color: '#ef4444', fontWeight: 600, fontSize: '0.72rem' }}>Not Found</span>
                              : row.masterMatchStatus === 'MISMATCH' ? <span style={{ color: '#f59e0b', fontWeight: 600, fontSize: '0.72rem' }}>Mismatch</span>
                                : '—'}
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>
                          {row.netTypeMatch === 'MATCH' ? <span style={{ color: '#10b981', fontSize: '0.72rem', fontWeight: 600 }}>OK</span>
                            : row.netTypeMatch === 'MISMATCH' ? <span style={{ color: '#f59e0b', fontSize: '0.72rem', fontWeight: 600 }}>Mismatch</span>
                              : '—'}
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>
                          {row.nameMatch === 'MATCH' ? <span style={{ color: '#10b981', fontSize: '0.72rem', fontWeight: 600 }}>OK</span>
                            : row.nameMatch === 'MISMATCH' ? <span style={{ color: '#f59e0b', fontSize: '0.72rem', fontWeight: 600 }}>Mismatch</span>
                              : '—'}
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>
                          {row.unitRateMatch === 'MATCH' ? <span style={{ color: '#10b981', fontSize: '0.72rem', fontWeight: 600 }}>OK</span>
                            : row.unitRateMatch === 'MISMATCH' ? <span style={{ color: '#f59e0b', fontSize: '0.72rem', fontWeight: 600 }}>Mismatch</span>
                              : '—'}
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>
                          <span style={{
                            padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700,
                            background: isMulti ? 'rgba(99,102,241,0.15)' : isDuplicate ? 'rgba(236,72,153,0.15)' : row.status === 'VALID' ? 'rgba(16,185,129,0.15)' : row.status === 'ERROR' ? 'rgba(239,68,68,0.15)' : row.status === 'WARNING' ? 'rgba(245,158,11,0.15)' : row.status === 'REJECTED' ? 'rgba(244,63,94,0.15)' : '#F1F5F9',
                            color: isMulti ? '#818cf8' : isDuplicate ? '#ec4899' : row.status === 'VALID' ? '#10b981' : row.status === 'ERROR' ? '#ef4444' : row.status === 'WARNING' ? '#f59e0b' : row.status === 'REJECTED' ? '#f43f5e' : 'var(--text-muted)'
                          }}>{isMulti ? 'Multiple Payment' : isDuplicate ? 'Duplicate Record' : row.status}</span>
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem', whiteSpace: 'nowrap' }}>
                          {hasDetail ? (
                            <button type="button" onClick={(e) => { e.stopPropagation(); setComparisonExpandedRow(expanded ? null : rowKey); }}
                              title={expanded ? 'Hide validation details' : 'View validation details'}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.2rem 0.55rem', borderRadius: 6, cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700,
                                background: errorCount > 0 ? 'rgba(239,68,68,0.12)' : warningCount > 0 ? 'rgba(245,158,11,0.12)' : isMulti ? 'rgba(99,102,241,0.12)' : 'rgba(245,158,11,0.12)',
                                border: errorCount > 0 ? '1px solid rgba(239,68,68,0.3)' : warningCount > 0 ? '1px solid rgba(245,158,11,0.3)' : isMulti ? '1px solid rgba(99,102,241,0.3)' : '1px solid rgba(245,158,11,0.3)',
                                color: errorCount > 0 ? '#ef4444' : warningCount > 0 ? '#f59e0b' : isMulti ? '#818cf8' : '#f59e0b'
                              }}>
                              {errorCount > 0 ? <XCircle size={12} /> : warningCount > 0 ? <AlertTriangle size={12} /> : isMulti ? <Layers size={12} /> : <AlertTriangle size={12} />}
                              {errorCount > 0 ? `${errorCount} Error${errorCount > 1 ? 's' : ''}` : warningCount > 0 ? `${warningCount} Warning${warningCount > 1 ? 's' : ''}` : isMulti ? 'Multiple Payment' : 'Details'}
                              <span style={{ opacity: 0.7, fontSize: '0.6rem' }}>{expanded ? '▲' : '▼'}</span>
                            </button>
                          ) : <span style={{ color: '#10b981', fontSize: '0.72rem' }}>—</span>}
                        </td>
                      </tr>
                      {expanded && hasDetail && (
                        <tr style={{ background: 'rgba(99,102,241,0.04)' }}>
                          <td colSpan={31} style={{ padding: '0.75rem 1.25rem' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.75rem' }}>
                              <div style={{ fontWeight: 700, color: '#475569', fontSize: '0.72rem' }}>
                                {row.refNo && row.refNo !== '—' ? `Ref No ${row.refNo}` : `Account No ${row.accountNo || '—'}`} — validation details
                              </div>
                              {errorCount > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                                  <strong style={{ color: '#ef4444' }}>Errors:</strong>
                                  {row.errors.map((err, idx) => (
                                    <div key={idx} style={{ color: '#ef4444', display: 'flex', gap: '0.3rem', alignItems: 'flex-start' }}>
                                      <XCircle size={11} style={{ flexShrink: 0, marginTop: 2 }} /> {err}
                                    </div>
                                  ))}
                                </div>
                              )}
                              {row.status === 'REJECTED' && row.rejectionReason && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', marginTop: '0.25rem' }}>
                                  <strong style={{ color: '#f43f5e' }}>Rejection Reason:</strong>
                                  <div style={{ color: '#f43f5e', display: 'flex', gap: '0.3rem', alignItems: 'flex-start' }}>
                                    <XCircle size={11} style={{ color: '#f43f5e', flexShrink: 0, marginTop: 2 }} /> {row.rejectionReason}
                                  </div>
                                </div>
                              )}
                              {row.multiplePaymentReason && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', marginTop: '0.25rem' }}>
                                  <strong style={{ color: '#818cf8' }}>Payment Obligation Details:</strong>
                                  <div style={{ color: '#818cf8', display: 'flex', gap: '0.3rem', alignItems: 'flex-start' }}>
                                    <Layers size={11} style={{ color: '#818cf8', flexShrink: 0, marginTop: 2 }} /> {row.multiplePaymentReason}
                                  </div>
                                </div>
                              )}
                              {warningCount > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                                  <strong style={{ color: '#f59e0b' }}>Warnings:</strong>
                                  {row.warnings.map((w, wi) => (
                                    <div key={wi} style={{ color: '#f59e0b', display: 'flex', gap: '0.3rem', alignItems: 'flex-start' }}>
                                      <AlertTriangle size={11} style={{ flexShrink: 0, marginTop: 2 }} /> {w}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            <TablePagination
              currentPage={comparisonPage}
              pageSize={comparisonPageSize}
              totalItems={filteredRows.length}
              onPageChange={setComparisonPage}
              onPageSizeChange={setComparisonPageSize}
            />
          </div>
          );
        })()}
      </div>
    );
  };

  const renderStagedReview = () => {
    if (!selectedReviewBatch) return null;

    const isCustomerBatch = reviewStagingRows.some(r => r.rowType === 'CUSTOMER_PROFILE');

    const renderCell = (val, prefix = '') => {
      if (val === undefined || val === null || String(val).trim() === '') {
        return <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>;
      }
      return prefix ? `${prefix}${val}` : String(val);
    };

    return (
      <div>
        <button
          onClick={() => { setActiveView('history'); setSelectedReviewBatch(null); }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            background: 'transparent',
            border: 'none',
            color: '#475569',
            cursor: 'pointer',
            marginBottom: '1rem',
            fontSize: '0.88rem',
            fontWeight: 600
          }}
        >
          <ArrowLeft size={16} /> Back to History
        </button>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
              Review Staging Batch: {selectedReviewBatch.filename}
            </h2>
            <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '0.25rem' }}>
              Batch ID: #{selectedReviewBatch.id} · Uploaded By: {selectedReviewBatch.uploadedBy} · Status: <span style={{ color: '#ef4444', fontWeight: 600 }}>{selectedReviewBatch.status}</span>
            </div>
          </div>
          <button
            onClick={() => handleSelectReviewBatch(selectedReviewBatch)}
            style={{
              background: '#F1F5F9',
              border: '1px solid var(--border-color)',
              borderRadius: 8,
              padding: '0.45rem 1rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              color: '#475569',
              fontSize: '0.82rem'
            }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        {reviewLoading ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: '#64748B' }}>
            <Loader size={24} className="animate-spin" />
          </div>
        ) : reviewError ? (
          <div style={{ color: '#ef4444', padding: '1rem', background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: 10 }}>
            {reviewError}
          </div>
        ) : reviewStagingRows.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: '#64748B' }}>
            No staging rows found for this batch.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)', maxWidth: '100%' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                  {isCustomerBatch ? (
                    [
                      'Row', 'Account No', 'Customer Name', 'Address', 'Ref. No.', 'Cost Code',
                      'Mobile', 'Capacity', 'Agreement Date', 'Bank', 'Branch',
                      'Bank Account', 'Solar Type', 'Unit Rate', 'Fix/Variable', 'L-Code', 'Status', 'Errors', 'Actions'
                    ].map(h => (
                      <th key={h} style={{ padding: '0.7rem 0.9rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                    ))
                  ) : (
                    [
                      'Row', 'Account No', 'Customer Name', 'From Date', 'To Date', 'Import Units', 'Export Units', 'Unit Cost', 'Status', 'Errors', 'Actions'
                    ].map(h => (
                      <th key={h} style={{ padding: '0.7rem 0.9rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                    ))
                  )}
                </tr>
              </thead>
              <tbody>
                {reviewStagingRows.map((row, i) => {
                  const isPending = !!row.pendingProposal;
                  const proposalType = isPending ? row.pendingProposal.actionType : '';
                  const hasErrors = row.errors && row.errors.length > 0;

                  return (
                    <tr key={row.stagingId || i} style={{ borderBottom: '1px solid #E2E8F0', background: i % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                      <td style={{ padding: '0.6rem 0.9rem', color: '#64748B' }}>{row.index}</td>
                      <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{renderCell(row.accountNo)}</td>
                      <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.customerName)}</td>

                      {isCustomerBatch ? (
                        <>
                          <td style={{ padding: '0.6rem 0.9rem', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{renderCell(row.customerAddress)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.refNo)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.costCode)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.mobileNo)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.panelCapacity)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.agreementDate)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.bankCode)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.branchCode)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.bankAccountNo)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.solarType)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{row.unitRate !== undefined && row.unitRate !== null && String(row.unitRate).trim() !== '' ? `LKR ${row.unitRate}` : <span style={{ color: '#ef4444', fontStyle: 'italic', fontWeight: 600, fontSize: '0.75rem' }}>Empty</span>}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.tariffType)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.billingMode)}</td>
                        </>
                      ) : (
                        <>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.fromDate)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', whiteSpace: 'nowrap' }}>{renderCell(row.toDate)}</td>
                          <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace' }}>{row.importUnits ?? '—'}</td>
                          <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace' }}>{row.exportUnits ?? '—'}</td>
                          <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{row.unitCost !== undefined ? `LKR ${row.unitCost}` : '—'}</td>
                        </>
                      )}

                      <td style={{ padding: '0.6rem 0.9rem' }}>
                        <span style={{
                          padding: '0.15rem 0.55rem', borderRadius: 20, fontSize: '0.7rem', fontWeight: 700,
                          background: row.validationStatus === 'VALID' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)',
                          color: row.validationStatus === 'VALID' ? '#10b981' : '#ef4444'
                        }}>{row.validationStatus}</span>
                      </td>

                      <td style={{ padding: '0.6rem 0.9rem', maxWidth: '250px' }}>
                        {hasErrors ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                            {row.errors.map((err, errIdx) => (
                              <div key={errIdx} style={{ color: '#ef4444', fontSize: '0.75rem', display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
                                <AlertTriangle size={12} style={{ flexShrink: 0 }} />
                                <span>{err.errorMessage || err.message || err}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: '#10b981', fontSize: '0.75rem', display: 'flex', gap: '0.2rem', alignItems: 'center' }}>
                            <Check size={12} /> Ready
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '0.6rem 0.9rem' }}>
                        {isPending ? (
                          <span style={{
                            padding: '0.15rem 0.55rem', borderRadius: 6, fontSize: '0.7rem', fontWeight: 700,
                            background: proposalType === 'DELETE' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
                            color: proposalType === 'DELETE' ? '#ef4444' : '#f59e0b'
                          }}>
                            Pending {proposalType}
                          </span>
                        ) : (
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            <button
                              onClick={() => setEditingStagingRow(row)}
                              style={{
                                padding: '0.25rem 0.5rem',
                                background: 'rgba(99,102,241,0.15)',
                                border: '1px solid rgba(99,102,241,0.3)',
                                color: '#818cf8',
                                borderRadius: 4,
                                fontSize: '0.72rem',
                                cursor: 'pointer',
                                fontWeight: 600
                              }}
                            >
                              Propose Edit
                            </button>
                            <button
                              onClick={() => handleProposeDelete(row.stagingId)}
                              style={{
                                padding: '0.25rem 0.5rem',
                                background: 'rgba(239,68,68,0.15)',
                                border: '1px solid rgba(239,68,68,0.3)',
                                color: '#ef4444',
                                borderRadius: 4,
                                fontSize: '0.72rem',
                                cursor: 'pointer',
                                fontWeight: 600
                              }}
                            >
                              Propose Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  // ════════════════════════════════════════════════════════════════════════
  //  UPLOAD HISTORY VIEW
  // ════════════════════════════════════════════════════════════════════════
  const renderHistory = () => (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>Excel Import Batches</h2>
          <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '0.25rem' }}>Manage and rollback uploaded data at the batch level</div>
        </div>
        <button onClick={fetchHistory} style={{ background: '#F1F5F9', border: '1px solid var(--border-color)', borderRadius: 8, padding: '0.45rem 1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#475569', fontSize: '0.82rem' }}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>
      {historyLoading ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: '#64748B' }}><Loader size={24} className="animate-spin" /></div>
      ) : uploadHistory.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: '#64748B' }}>
          <FileSpreadsheet size={40} style={{ marginBottom: '0.75rem', opacity: 0.4 }} />
          <div>No upload history found.</div>
        </div>
      ) : (
        <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border-color)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)' }}>
                {['ID', 'Filename', 'Uploaded By', 'Records', 'Billing', 'Customers', 'Status', 'Date', 'Actions'].map(h => (
                  <th key={h} style={{ padding: '0.7rem 0.9rem', textAlign: 'left', fontWeight: 600, color: '#475569', fontSize: '0.72rem', textTransform: 'uppercase' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {uploadHistory.map((h, i) => (
                <tr key={h.id || i} style={{ borderBottom: '1px solid #E2E8F0', background: i % 2 === 0 ? 'transparent' : '#F8FAFC' }}>
                  <td style={{ padding: '0.6rem 0.9rem', color: '#64748B', fontFamily: 'monospace' }}>#{h.id}</td>
                  <td style={{ padding: '0.6rem 0.9rem', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{h.filename || '—'}</td>
                  <td style={{ padding: '0.6rem 0.9rem', color: '#475569' }}>{h.uploadedBy || '—'}</td>
                  <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace' }}>{h.rowsProcessed ?? '—'}</td>
                  <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace', color: '#6366f1' }}>{h.billingInserted ?? '—'}</td>
                  <td style={{ padding: '0.6rem 0.9rem', fontFamily: 'monospace', color: '#10b981' }}>{h.newCustomers ?? '—'}</td>
                  <td style={{ padding: '0.6rem 0.9rem' }}>
                    <span style={{
                      padding: '0.15rem 0.55rem', borderRadius: 20, fontSize: '0.7rem', fontWeight: 700,
                      background: h.status === 'SUCCESS' || h.status === 'COMPLETED' ? 'rgba(16,185,129,0.15)' : h.status === 'FAILED' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
                      color: h.status === 'SUCCESS' || h.status === 'COMPLETED' ? '#10b981' : h.status === 'FAILED' ? '#ef4444' : '#f59e0b'
                    }}>{h.status}</span>
                  </td>
                  <td style={{ padding: '0.6rem 0.9rem', color: '#64748B', fontSize: '0.78rem' }}>
                    {h.uploadTime ? new Date(h.uploadTime).toLocaleString() : '—'}
                  </td>
                  <td style={{ padding: '0.6rem 0.9rem' }}>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button onClick={() => setBatchDetails(h)} style={{ padding: '0.25rem 0.5rem', background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#475569', borderRadius: 5, fontSize: '0.72rem', cursor: 'pointer' }}>Details</button>
                      <button onClick={() => handleEditBatch(h)} style={{ padding: '0.25rem 0.5rem', background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.2)', color: '#818cf8', borderRadius: 5, fontSize: '0.72rem', cursor: 'pointer' }}>Rename</button>
                      {h.status === 'PENDING_APPROVAL' && (
                        <button onClick={() => handleSelectReviewBatch(h)} style={{ padding: '0.25rem 0.5rem', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.2)', color: '#10b981', borderRadius: 5, fontSize: '0.72rem', cursor: 'pointer' }}>Review</button>
                      )}
                      {(isAdmin || h.status === 'PENDING_APPROVAL') && (
                        <button onClick={() => handleDeleteBatch(h)} style={{ padding: '0.25rem 0.5rem', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', color: '#ef4444', borderRadius: 5, fontSize: '0.72rem', cursor: 'pointer' }}>Delete</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Batch Details Modal */}
      {batchDetails && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, padding: '1.5rem', backdropFilter: 'blur(8px)' }}>
          <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)', borderRadius: 24, width: '100%', maxWidth: '500px', padding: '2rem', boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0F172A' }}>Batch Details</h3>
              <button onClick={() => setBatchDetails(null)} style={{ background: '#F8FAFC', border: '1px solid rgba(226, 232, 240, 0.9)', width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', cursor: 'pointer' }}><X size={17} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.88rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Batch ID</span>
                <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>#{batchDetails.id}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Uploaded File</span>
                <span style={{ fontWeight: 600, maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{batchDetails.filename}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Uploaded By</span>
                <span>{batchDetails.uploadedBy}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Upload Date/Time</span>
                <span>{batchDetails.uploadTime ? new Date(batchDetails.uploadTime).toLocaleString() : '—'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Total Rows Processed</span>
                <span style={{ fontFamily: 'monospace' }}>{batchDetails.rowsProcessed}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Billing Records Inserted</span>
                <span style={{ fontFamily: 'monospace', color: '#6366f1', fontWeight: 600 }}>{batchDetails.billingInserted}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>New Customers Created</span>
                <span style={{ fontFamily: 'monospace', color: '#10b981', fontWeight: 600 }}>{batchDetails.newCustomers}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Errors Flagged</span>
                <span style={{ fontFamily: 'monospace', color: batchDetails.errorsCount > 0 ? '#ef4444' : 'var(--text-secondary)' }}>{batchDetails.errorsCount}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '0.5rem' }}>
                <span style={{ color: '#475569' }}>Import Status</span>
                <span style={{
                  padding: '0.15rem 0.55rem', borderRadius: 20, fontSize: '0.7rem', fontWeight: 700,
                  background: batchDetails.status === 'SUCCESS' || batchDetails.status === 'COMPLETED' ? 'rgba(16,185,129,0.15)' : (batchDetails.status === 'FAILED' || batchDetails.status === 'REJECTED') ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
                  color: batchDetails.status === 'SUCCESS' || batchDetails.status === 'COMPLETED' ? '#10b981' : (batchDetails.status === 'FAILED' || batchDetails.status === 'REJECTED') ? '#ef4444' : '#f59e0b'
                }}>{batchDetails.status}</span>
              </div>
              {batchDetails.rejectionReason && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', borderTop: '1px solid #E2E8F0', paddingTop: '0.75rem', marginTop: '0.25rem' }}>
                  <span style={{ color: '#ef4444', fontWeight: 600, fontSize: '0.78rem' }}>Rejection Reason</span>
                  <span style={{ color: '#475569', background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.15)', borderRadius: 10, padding: '0.6rem 0.8rem', fontSize: '0.82rem', lineHeight: 1.4 }}>{batchDetails.rejectionReason}</span>
                </div>
              )}
            </div>
            <button onClick={() => setBatchDetails(null)} style={{ width: '100%', marginTop: '1.5rem', padding: '0.65rem', background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#0F172A', borderRadius: 9999, cursor: 'pointer', fontWeight: 600 }}>Close Details</button>
          </div>
        </div>
      )}

      {/* Edit (Rename) Batch Modal */}
      {editingBatch && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, padding: '1.5rem', backdropFilter: 'blur(8px)' }}>
          <form onSubmit={handleSaveBatchRename} style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)', borderRadius: 24, width: '100%', maxWidth: '450px', padding: '2rem', boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0F172A' }}>Rename Import Batch</h3>
              <button type="button" onClick={() => setEditingBatch(null)} style={{ background: '#F8FAFC', border: '1px solid rgba(226, 232, 240, 0.9)', width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', cursor: 'pointer' }}><X size={17} /></button>
            </div>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', color: '#475569', marginBottom: '0.5rem', fontWeight: 600 }}>Batch Name (Filename)</label>
              <input type="text" value={editBatchName} onChange={e => setEditBatchName(e.target.value)} style={{ width: '100%', padding: '0.7rem 0.9rem', borderRadius: 12, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.88rem' }} required placeholder="Enter new filename..." />
            </div>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button type="button" onClick={() => setEditingBatch(null)} style={{ flex: 1, padding: '0.65rem', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#475569', borderRadius: 9999, cursor: 'pointer', fontWeight: 600 }}>Cancel</button>
              <button type="submit" style={{ flex: 1, padding: '0.65rem', background: '#007AFF', border: 'none', color: 'white', borderRadius: 9999, cursor: 'pointer', fontWeight: 700, boxShadow: '0 4px 14px rgba(0, 122, 255, 0.25)' }}>Save Changes</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );

  // ════════════════════════════════════════════════════════════════════════
  //  MAIN RENDER
  // ════════════════════════════════════════════════════════════════════════
  return (
    <div className="upload-workflow-page page-wrapper animate-fade-in" style={{ width: '100%', boxSizing: 'border-box', padding: '2rem 2.5rem 4rem 2.5rem', maxWidth: 1600, margin: '0 auto' }}>
      {/* Top Breadcrumb Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.75rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <button onClick={() => navigate('/monthly-directory')} title="Back to Monthly Directory" style={{
            padding: '0.55rem 1.25rem', borderRadius: 9999, fontSize: '0.84rem', fontWeight: 600, cursor: 'pointer',
            background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)',
            color: '#0F172A', display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
            boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
            transition: 'all 0.15s ease'
          }}>
            <ArrowLeft size={15} style={{ color: '#007AFF' }} /> Directory
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: '0.92rem', color: '#64748B' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#007AFF', fontWeight: 700 }}>
              <Upload size={17} />
              <span>Upload Data</span>
            </div>
            <span style={{ color: '#CBD5E1' }}>›</span>
            <span style={{ color: '#0F172A', fontWeight: 800 }}>
              {session?.sessionId ? `Multi-File Import (Session ${session.sessionId})` : 'Multi-File Import (Session 150)'}
            </span>
            {billingContext?.month && (
              <span style={{
                background: '#EFF6FF',
                color: '#007AFF',
                border: '1px solid #BFDBFE',
                padding: '0.25rem 0.85rem',
                borderRadius: 9999,
                fontSize: '0.78rem',
                fontWeight: 700,
                marginLeft: '0.4rem'
              }}>
                {billingContext.month} {billingContext.division ? `• ${billingContext.division}` : ''}
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {/* User Avatar Badge */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)', padding: '0.35rem 0.95rem', borderRadius: 9999, boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)' }}>
            <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'linear-gradient(135deg, #007AFF, #0051FF)', color: 'white', fontSize: '0.75rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              AD
            </div>
            <div style={{ fontSize: '0.78rem' }}>
              <div style={{ fontWeight: 700, color: '#0F172A', lineHeight: 1.2 }}>{user?.username || 'admin'}</div>
              <div style={{ fontSize: '0.68rem', color: '#64748B' }}>{user?.role || 'Administrator'}</div>
            </div>
          </div>
        </div>
      </div>

      {activeView === 'history' ? renderHistory() : activeView === 'staged-review' ? renderStagedReview() : (
        <div className="card" style={{ padding: '2.5rem 2.75rem', borderRadius: 28, background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.75)', boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}>
          {/* Rejection Alert Banner */}
          {latestRejected && wizardStep === 1 && !session && (
            <div style={{
              background: '#FEF2F2',
              border: '1px solid #FECACA', borderRadius: 20,
              padding: '1.35rem 1.6rem', marginBottom: '1.75rem',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem',
              boxShadow: '0 4px 16px rgba(220,38,38,0.06)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div style={{ width: 46, height: 46, borderRadius: 14, background: '#FEE2E2', border: '1px solid #FCA5A5', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <AlertTriangle size={24} color="#DC2626" />
                </div>
                <div>
                  <div style={{ fontWeight: 800, color: '#991B1B', fontSize: '1.05rem', letterSpacing: '-0.02em' }}>
                    Import Batch Rejected by Admin
                  </div>
                  <div style={{ fontSize: '0.85rem', color: '#B91C1C', marginTop: '0.2rem' }}>
                    Batch: <strong style={{ color: '#7F1D1D' }}>{latestRejected.filename || 'Multi-File Import (Session 150)'}</strong> was rejected.
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#7F1D1D', marginTop: '0.25rem' }}>
                    Please correct the issues in your Excel sheets and start a new import session below.
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  showToast(latestRejected.rejectionReason ? `Rejection details: ${latestRejected.rejectionReason}` : 'Batch was rejected during review by Administrator.', 'warning');
                }}
                style={{
                  padding: '0.6rem 1.35rem', borderRadius: 9999,
                  background: '#DC2626', border: 'none',
                  color: '#FFFFFF', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '0.5rem', transition: 'all 0.15s ease',
                  boxShadow: '0 4px 12px rgba(220,38,38,0.25)'
                }}
              >
                View Rejection Details <ExternalLink size={14} />
              </button>
            </div>
          )}

          {/* Session banner */}
          {session && session.hasActiveSession && (
            <SessionBanner session={session} onDiscard={handleDiscardSession} />
          )}

          {/* Step indicator */}
          <WizardStepBar
            currentStep={wizardStep}
            steps={WIZARD_STEPS}
            sessionStage={session?.stage || 'PENDING_MASTER'}
            onStepClick={(stepNum) => setWizardStep(stepNum)}
            isStepAccessible={isStepAccessible}
          />

          {/* Step content */}
          {wizardStep === 1 && renderStep1()}
          {wizardStep === 2 && renderStep2()}
          {wizardStep === 3 && renderStep3()}
          {wizardStep === 4 && renderStep4()}
          {wizardStep === 5 && renderStep5()}
          {wizardStep === 6 && renderStep6()}

          {/* Wizard Bottom Footer Bar matching Image 2 */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2.5rem', paddingTop: '1.5rem', borderTop: '1px solid #E2E8F0' }}>
            <div style={{ fontSize: '0.88rem', color: '#64748B', fontWeight: 500 }}>
              Step {wizardStep} of 6 — <strong style={{ color: '#0F172A' }}>{WIZARD_STEPS[wizardStep - 1].label}</strong>
            </div>

            <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center' }}>
              {wizardStep > 1 && isStepAccessible(wizardStep - 1) && (
                <button onClick={() => setWizardStep(wizardStep - 1)}
                  style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)', color: '#0F172A', borderRadius: 9999, padding: '0.65rem 1.6rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.86rem', fontWeight: 600, boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)' }}>
                  ← Back
                </button>
              )}
              {wizardStep < 6 && isStepAccessible(wizardStep + 1) && (
                <button onClick={() => setWizardStep(wizardStep + 1)}
                  style={{
                    background: '#007AFF',
                    border: 'none', color: 'white', borderRadius: 9999, padding: '0.65rem 2.2rem',
                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem',
                    fontSize: '0.88rem', fontWeight: 700, boxShadow: '0 4px 14px rgba(0, 122, 255, 0.25)',
                    transition: 'all 0.2s ease'
                  }}>
                  Next →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Monthly Customer Directory — name & save dialog (post Step 6 approval) */}
      {showDirectoryNaming && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '1.5rem', backdropFilter: 'blur(8px)' }}>
          <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)', borderRadius: 24, width: '100%', maxWidth: '520px', padding: '2rem', boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Archive size={20} color="#10b981" /> Save Monthly Customer Directory</h3>
              <button type="button" onClick={() => { if (!savingDirectory) setShowDirectoryNaming(false); }} style={{ background: '#F8FAFC', border: '1px solid rgba(226, 232, 240, 0.9)', width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', cursor: 'pointer' }}><X size={17} /></button>
            </div>
            <p style={{ margin: '0 0 1.25rem 0', fontSize: '0.84rem', color: '#475569', lineHeight: 1.6 }}>
              The approved dataset for <strong style={{ color: '#0F172A' }}>{directoryBillingMonth}</strong>{billingContext.division && <> — <strong style={{ color: '#0F172A' }}>{billingContext.division} Division</strong></>} will be archived permanently as a separate monthly snapshot. Enter or edit a name below.
            </p>
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', color: '#475569', marginBottom: '0.5rem', fontWeight: 600 }}>Dataset Name</label>
              <input type="text" autoFocus value={directoryName} onChange={e => setDirectoryName(e.target.value)} placeholder={`${directoryBillingMonth} Billing`} style={{ width: '100%', padding: '0.7rem 0.9rem', borderRadius: 12, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.9rem' }} />
              <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '0.4rem' }}>Leave blank to use the default: <strong>{directoryBillingMonth} Billing</strong></div>
            </div>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button type="button" disabled={savingDirectory} onClick={() => setShowDirectoryNaming(false)} style={{ flex: 1, padding: '0.7rem', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#475569', borderRadius: 9999, cursor: savingDirectory ? 'not-allowed' : 'pointer', fontWeight: 600 }}>Cancel</button>
              <button type="button" disabled={savingDirectory} onClick={handleConfirmSaveDirectory} style={{ flex: 2, padding: '0.7rem', background: '#34C759', border: 'none', color: 'white', borderRadius: 9999, cursor: savingDirectory ? 'not-allowed' : 'pointer', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', boxShadow: '0 4px 14px rgba(52, 199, 89, 0.25)', opacity: savingDirectory ? 0.7 : 1 }}>
                {savingDirectory ? <><Loader size={15} className="animate-spin" /> {saveProgressStage}</> : <><Save size={15} /> Save & Finalize Import</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Row Correction Modal */}
      {correctingRow && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, padding: '1.5rem', backdropFilter: 'blur(8px)' }}>
          <div style={{ background: '#FFFFFF', border: '1px solid rgba(226, 232, 240, 0.8)', borderRadius: 24, width: '100%', maxWidth: '650px', padding: '2rem', boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.22)', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0F172A' }}>Correct Row #{correctingRow.rowNum || correctingRow.accountNo}</h3>
              <button onClick={() => setCorrectingRow(null)} style={{ background: '#F8FAFC', border: '1px solid rgba(226, 232, 240, 0.9)', width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', cursor: 'pointer' }}><X size={17} /></button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginBottom: '1.75rem' }}>
              {wizardStep === 1 && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', maxHeight: '55vh', overflowY: 'auto', paddingRight: '0.25rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Account No</label>
                    <input
                      type="text"
                      value={correctingFields.accountNo || ''}
                      onChange={e => { clearFieldHighlight('accountNo'); setCorrectingFields(p => ({ ...p, accountNo: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('accountNo')}
                      style={getFieldInputStyle('accountNo', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Customer Name</label>
                    <input
                      type="text"
                      value={correctingFields.customerName || ''}
                      onChange={e => { clearFieldHighlight('customerName'); setCorrectingFields(p => ({ ...p, customerName: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('customerName')}
                      style={getFieldInputStyle('customerName', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div style={{ gridColumn: 'span 2' }}>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Customer Address</label>
                    <input
                      type="text"
                      value={correctingFields.customerAddress || ''}
                      onChange={e => { clearFieldHighlight('customerAddress'); setCorrectingFields(p => ({ ...p, customerAddress: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('customerAddress')}
                      style={getFieldInputStyle('customerAddress', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Ref. No.</label>
                    <input
                      type="text"
                      value={correctingFields.refNo || ''}
                      onChange={e => { clearFieldHighlight('refNo'); setCorrectingFields(p => ({ ...p, refNo: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('refNo')}
                      style={getFieldInputStyle('refNo', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Cost Code</label>
                    <input
                      type="text"
                      value={correctingFields.costCode || ''}
                      onChange={e => { clearFieldHighlight('costCode'); setCorrectingFields(p => ({ ...p, costCode: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('costCode')}
                      style={getFieldInputStyle('costCode', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Mobile Number</label>
                    <input
                      type="text"
                      value={correctingFields.mobileNo || ''}
                      onChange={e => { clearFieldHighlight('mobileNo'); setCorrectingFields(p => ({ ...p, mobileNo: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('mobileNo')}
                      style={getFieldInputStyle('mobileNo', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Panel Capacity (kW)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={correctingFields.panelCapacity !== undefined && correctingFields.panelCapacity !== null ? correctingFields.panelCapacity : ''}
                      onChange={e => { clearFieldHighlight('panelCapacity'); setCorrectingFields(p => ({ ...p, panelCapacity: e.target.value === '' ? '' : parseFloat(e.target.value) })); }}
                      onFocus={() => clearFieldHighlight('panelCapacity')}
                      style={getFieldInputStyle('panelCapacity', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Agreement Date (YYYY-MM-DD)</label>
                    <input
                      type="date"
                      value={correctingFields.agreementDate || ''}
                      onChange={e => { clearFieldHighlight('agreementDate'); setCorrectingFields(p => ({ ...p, agreementDate: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('agreementDate')}
                      style={getFieldInputStyle('agreementDate', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Bank Code</label>
                    <input
                      type="text"
                      value={correctingFields.bankCode || ''}
                      onChange={e => { clearFieldHighlight('bankCode'); setCorrectingFields(p => ({ ...p, bankCode: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('bankCode')}
                      style={getFieldInputStyle('bankCode', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Branch Code</label>
                    <input
                      type="text"
                      value={correctingFields.branchCode || ''}
                      onChange={e => { clearFieldHighlight('branchCode'); setCorrectingFields(p => ({ ...p, branchCode: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('branchCode')}
                      style={getFieldInputStyle('branchCode', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Bank Account No</label>
                    <input
                      type="text"
                      value={correctingFields.bankAccountNo || ''}
                      onChange={e => { clearFieldHighlight('bankAccountNo'); setCorrectingFields(p => ({ ...p, bankAccountNo: e.target.value })); }}
                      onFocus={() => clearFieldHighlight('bankAccountNo')}
                      style={getFieldInputStyle('bankAccountNo', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Solar Type</label>
                    <select
                      value={normalizeSolarTypeOption(correctingFields.solarType) || ''}
                      onChange={e => { clearFieldHighlight('solarType'); setCorrectingFields(p => { const next = { ...p, solarType: e.target.value }; next.billingMode = deriveLCode(next.solarType || '', next.tariffType || ''); return next; }); }}
                      onFocus={() => clearFieldHighlight('solarType')}
                      style={getFieldInputStyle('solarType', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem', appearance: 'auto' })}
                    >
                      <option value="">Select Solar Type</option>
                      <option value="Net Metering">Net Metering</option>
                      <option value="Net Accounting">Net Accounting</option>
                      <option value="Net Plus">Net Plus</option>
                      <option value="Net Plus Plus">Net Plus Plus</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Unit Rate (LKR)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={correctingFields.unitRate !== undefined && correctingFields.unitRate !== null ? correctingFields.unitRate : ''}
                      onChange={e => { clearFieldHighlight('unitRate'); setCorrectingFields(p => ({ ...p, unitRate: e.target.value === '' ? '' : parseFloat(e.target.value) })); }}
                      onFocus={() => clearFieldHighlight('unitRate')}
                      style={getFieldInputStyle('unitRate', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Fix/Variable</label>
                    <select
                      value={normalizeTariffType(correctingFields.tariffType) || ''}
                      onChange={e => { clearFieldHighlight('tariffType'); setCorrectingFields(p => { const next = { ...p, tariffType: e.target.value }; next.billingMode = deriveLCode(next.solarType || '', next.tariffType || ''); return next; }); }}
                      onFocus={() => clearFieldHighlight('tariffType')}
                      style={getFieldInputStyle('tariffType', { width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem', appearance: 'auto' })}
                    >
                      <option value="">Select Fix/Variable</option>
                      <option value="Fix">Fix</option>
                      <option value="Variable">Variable</option>
                    </select>
                  </div>
                  <div style={{ gridColumn: 'span 2' }}>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>L-Code</label>
                    <input type="text" value={correctingFields.billingMode || ''} disabled readOnly style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#F1F5F9', border: '1px solid var(--border-color)', color: '#64748B', fontSize: '0.85rem', cursor: 'not-allowed' }} />
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Account No</label>
                    <input type="text" value={correctingFields.accountNo || ''} onChange={e => setCorrectingFields(p => ({ ...p, accountNo: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Previous Reading Date</label>
                      <input type="date" value={correctingFields.prevReadingDate || ''} onChange={e => setCorrectingFields(p => ({ ...p, prevReadingDate: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Current Reading Date</label>
                      <input type="date" value={correctingFields.currReadingDate || ''} onChange={e => setCorrectingFields(p => ({ ...p, currReadingDate: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                  </div>
                </>
              )}

              {wizardStep === 3 && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Account No</label>
                      <input type="text" value={correctingFields.accountNo || ''} onChange={e => setCorrectingFields(p => ({ ...p, accountNo: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Unit Rate (LKR)</label>
                      <input type="number" step="0.01" value={correctingFields.unitRate || correctingFields.effectiveUnitRate || ''} onChange={e => setCorrectingFields(p => ({ ...p, unitRate: e.target.value, effectiveUnitRate: parseFloat(e.target.value) }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>kWh Import</label>
                      <input type="number" step="1" value={correctingFields.kwhImport ?? ''} onChange={e => setCorrectingFields(p => ({ ...p, kwhImport: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>kWh Export</label>
                      <input type="number" step="1" value={correctingFields.kwhExport ?? ''} onChange={e => setCorrectingFields(p => ({ ...p, kwhExport: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Bill Outstanding Set Off (Charges)</label>
                    <input type="number" step="0.01" value={correctingFields.billSetOff ?? ''} onChange={e => setCorrectingFields(p => ({ ...p, billSetOff: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                  </div>
                </>
              )}

              {wizardStep === 4 && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Account No</label>
                      <input type="text" value={correctingFields.accountNo || ''} onChange={e => setCorrectingFields(p => ({ ...p, accountNo: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Name (NPAY Name)</label>
                      <input type="text" value={correctingFields.npayName || ''} onChange={e => setCorrectingFields(p => ({ ...p, npayName: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Net Type (NPAY Net Type)</label>
                      <input type="text" value={correctingFields.npayNetType || ''} onChange={e => setCorrectingFields(p => ({ ...p, npayNetType: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Energy Purchase</label>
                      <input type="number" step="0.01" value={correctingFields.energyPurchase ?? ''} onChange={e => setCorrectingFields(p => ({ ...p, energyPurchase: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Bill Set Off</label>
                      <input type="number" step="0.01" value={correctingFields.billSetOff ?? ''} onChange={e => setCorrectingFields(p => ({ ...p, billSetOff: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Retention Money</label>
                      <input type="number" step="0.01" value={correctingFields.retentionMoney ?? ''} onChange={e => setCorrectingFields(p => ({ ...p, retentionMoney: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                    </div>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: '#475569', marginBottom: '0.4rem', fontWeight: 600 }}>Payment</label>
                    <input type="number" step="0.01" value={correctingFields.payment ?? ''} onChange={e => setCorrectingFields(p => ({ ...p, payment: e.target.value }))} style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 8, background: '#FFFFFF', border: '1px solid #CBD5E1', color: '#0F172A', fontSize: '0.85rem' }} />
                  </div>
                </>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button onClick={() => setCorrectingRow(null)} style={{ flex: 1, padding: '0.65rem', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#475569', borderRadius: 9999, cursor: 'pointer', fontWeight: 600 }}>Cancel</button>
              <button onClick={handleSaveCorrection} style={{ flex: 1, padding: '0.65rem', background: '#007AFF', border: 'none', color: 'white', borderRadius: 9999, cursor: 'pointer', fontWeight: 700, boxShadow: '0 4px 14px rgba(0, 122, 255, 0.25)' }}>Save Edits</button>
            </div>
          </div>
        </div>
      )}

      <ProposeEditStagingRowModal
        isOpen={!!editingStagingRow}
        onClose={() => setEditingStagingRow(null)}
        row={editingStagingRow}
        onSave={handleSaveProposeEdit}
        loading={proposeEditStagingLoading}
      />
    </div>
  );
};

const ProposeEditStagingRowModal = ({ isOpen, onClose, row, onSave, loading }) => {
  const [fields, setFields] = useState({});

  useEffect(() => {
    if (row) {
      const cleanFields = { ...row };
      delete cleanFields.stagingId;
      delete cleanFields.validationStatus;
      delete cleanFields.errors;
      delete cleanFields.index;
      delete cleanFields.rowType;
      delete cleanFields.pendingProposal;
      setFields(cleanFields);
    }
  }, [row]);

  if (!isOpen || !row) return null;

  const handleChange = (key, value) => {
    setFields(prev => {
      const updated = {
        ...prev,
        [key]: value
      };
      if (key === 'solarType' || key === 'tariffType') {
        updated.billingMode = deriveLCode(updated.solarType || '', updated.tariffType || '');
      }
      return updated;
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(row.stagingId, fields);
  };

  const isBilling = row.rowType !== 'CUSTOMER_PROFILE';

  return (
    <div className="modal-overlay" style={{ background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(8px)' }}>
      <div className="modal-container" style={{ maxWidth: '650px', width: '90%', maxHeight: '90vh', overflowY: 'auto', borderRadius: 24, boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.22)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(226, 232, 240, 0.8)', paddingBottom: '0.85rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0F172A' }}>
            Propose Row Correction (Row #{row.rowNum || row.index})
          </h3>
          <button type="button" onClick={onClose} style={{ background: '#F8FAFC', border: '1px solid rgba(226, 232, 240, 0.9)', width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', cursor: 'pointer', fontSize: '1.1rem' }}>×</button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginTop: '0.5rem' }}>

          {row.errors && row.errors.length > 0 && (
            <div style={{ padding: '0.75rem 1rem', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: 'var(--danger)' }} />
                Validation Errors:
              </div>
              {row.errors.map((err, idx) => {
                const message = typeof err === 'string' ? err : (err.errorMessage || err.message || '');
                const field = typeof err === 'string' ? '' : (err.field ? `[${err.field}] ` : '');
                return (
                  <div key={idx} style={{ fontSize: '0.78rem', color: '#475569', marginLeft: '0.75rem' }}>
                    • {field}{message}
                  </div>
                );
              })}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', maxHeight: '400px', overflowY: 'auto', paddingRight: '0.5rem' }}>
            {isBilling ? (
              <>
                <div className="form-group">
                  <label className="form-label">Account No</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.accountNo || ''}
                    readOnly
                    style={{ background: '#F1F5F9', cursor: 'not-allowed', color: '#64748B' }}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Customer Name</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.customerName || ''}
                    onChange={(e) => handleChange('customerName', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">From Date (YYYY-MM-DD)</label>
                  <input
                    type="date"
                    className="login-form-input"
                    value={fields.fromDate || ''}
                    onChange={(e) => handleChange('fromDate', e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">To Date (YYYY-MM-DD)</label>
                  <input
                    type="date"
                    className="login-form-input"
                    value={fields.toDate || ''}
                    onChange={(e) => handleChange('toDate', e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Import Units (kWh)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="login-form-input"
                    value={fields.importUnits !== undefined && fields.importUnits !== null ? fields.importUnits : ''}
                    onChange={(e) => handleChange('importUnits', e.target.value === '' ? '' : parseFloat(e.target.value))}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Export Units (kWh)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="login-form-input"
                    value={fields.exportUnits !== undefined && fields.exportUnits !== null ? fields.exportUnits : ''}
                    onChange={(e) => handleChange('exportUnits', e.target.value === '' ? '' : parseFloat(e.target.value))}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Unit Cost (LKR)</label>
                  <input
                    type="number"
                    step="0.001"
                    className="login-form-input"
                    value={fields.unitCost !== undefined && fields.unitCost !== null ? fields.unitCost : ''}
                    onChange={(e) => handleChange('unitCost', e.target.value === '' ? '' : parseFloat(e.target.value))}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Bank Code</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.bankCode || ''}
                    onChange={(e) => handleChange('bankCode', e.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="form-group">
                  <label className="form-label">Account No</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.accountNo || ''}
                    readOnly
                    style={{ background: '#F1F5F9', cursor: 'not-allowed', color: '#64748B' }}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Customer Name</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.customerName || ''}
                    onChange={(e) => handleChange('customerName', e.target.value)}
                    required
                  />
                </div>
                <div className="form-group" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">Customer Address</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.customerAddress || ''}
                    onChange={(e) => handleChange('customerAddress', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Mobile Number</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.mobileNo || ''}
                    onChange={(e) => handleChange('mobileNo', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Panel Capacity (kW)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="login-form-input"
                    value={fields.panelCapacity !== undefined && fields.panelCapacity !== null ? fields.panelCapacity : ''}
                    onChange={(e) => handleChange('panelCapacity', e.target.value === '' ? '' : parseFloat(e.target.value))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Agreement Date (YYYY-MM-DD)</label>
                  <input
                    type="date"
                    className="login-form-input"
                    value={fields.agreementDate || ''}
                    onChange={(e) => handleChange('agreementDate', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Solar Type (Net Plus/Net Metering/Net Accounting)</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.solarType || ''}
                    onChange={(e) => handleChange('solarType', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Bank Code</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.bankCode || ''}
                    onChange={(e) => handleChange('bankCode', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Branch Code</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.branchCode || ''}
                    onChange={(e) => handleChange('branchCode', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Bank Account No</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.bankAccountNo || ''}
                    onChange={(e) => handleChange('bankAccountNo', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Unit Rate (LKR)</label>
                  <input
                    type="number"
                    step="0.001"
                    className="login-form-input"
                    value={fields.unitRate !== undefined && fields.unitRate !== null ? fields.unitRate : ''}
                    onChange={(e) => handleChange('unitRate', e.target.value === '' ? '' : parseFloat(e.target.value))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Ref. No.</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.refNo || ''}
                    onChange={(e) => handleChange('refNo', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Cost Code</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.costCode || ''}
                    onChange={(e) => handleChange('costCode', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Fix/Variable</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.tariffType || ''}
                    onChange={(e) => handleChange('tariffType', e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ gridColumn: 'span 2' }}>
                  <label className="form-label">L-Code</label>
                  <input
                    type="text"
                    className="login-form-input"
                    value={fields.billingMode || ''}
                    disabled
                    readOnly
                    style={{ background: '#F1F5F9', color: '#64748B', cursor: 'not-allowed' }}
                  />
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid rgba(226, 232, 240, 0.8)', paddingTop: '1rem', marginTop: '0.5rem' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{ padding: '0.6rem 1.35rem', background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#475569', borderRadius: 9999, cursor: loading ? 'not-allowed' : 'pointer', fontWeight: 600, fontSize: '0.85rem' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{ minWidth: '140px', padding: '0.6rem 1.5rem', background: '#007AFF', border: 'none', color: 'white', borderRadius: 9999, cursor: loading ? 'not-allowed' : 'pointer', fontWeight: 700, fontSize: '0.85rem', boxShadow: '0 4px 14px rgba(0, 122, 255, 0.25)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
            >
              {loading ? <Loader size={14} className="animate-spin" /> : 'Propose Edits'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default UploadPage;
